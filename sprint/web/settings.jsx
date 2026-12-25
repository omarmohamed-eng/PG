// Settings of a project: everything about how it works, changed by its admins.
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  S,
  T,
  api,
  attempt,
  commas,
  cx,
  dots,
  go,
  num,
  plural,
  reboot,
  setQ,
  st,
  t,
  team,
  toast,
  ty,
  uniq,
  use,
  useSlim,
  useProjectItems,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Btn,
  Check,
  Colors,
  Dialog,
  Empty,
  Ib,
  Icon,
  Input,
  Menu,
  Pick,
  Row,
  Seg,
  Switch,
  confirm,
  copy,
  prompt,
  show,
} from './ui.jsx';
import { Square, TeamDot, TypeIcon, UserPick, flowFor, typeOpts, userOpts } from './bits.jsx';
import { TABS } from './panels.jsx';
import { errText } from './errors.js';
import { drag } from './dnd.js';
import { lazy } from './lazy.jsx';

const Flow = lazy(() => import('./flow.jsx'), 'Flow'),
  Greeting = lazy(() => import('./greet.jsx'), 'Greeting'),
  Editor = lazy(() => import('./editor.jsx'), 'Editor');
const SECTIONS = {
  details: [T('Details'), 'settings-2', T('Project')],
  people: [T('People and access'), 'users', T('Project')],
  welcome: [T('Welcome'), 'footprints', T('Project')],
  pages: [T('Pages and sprints'), 'panels-top-left', T('Project')],
  client: [T('Page for a client'), 'globe', T('Project')],
  types: [T('Types of items'), 'shapes', T('How the work goes')],
  workflow: [T('Workflow'), 'workflow', T('How the work goes')],
  board: [T('Boards'), 'columns-3', T('How the work goes')],
  fields: [T('Fields'), 'text-cursor-input', T('How the work goes')],
  components: [T('Components'), 'component', T('How the work goes')],
  more: [T('Copy, archive, delete'), 'archive', T('The rest')],
};
const patch = (p, body, said = t('Saved')) => attempt(() => api.patch(`/projects/${p.id}`, body), said);
export const Head = ({ title, about, children }) => (
  <header class="phead sethead">
    <div>
      <h2>{title}</h2>
      {about && <p>{about}</p>}
    </div>
    {children && (
      <>
        <span class="sp" />
        {children}
      </>
    )}
  </header>
);

export function Settings({ p }) {
  const at = use(() => S.route.parts[3]),
    slim = useSlim(),
    k = SECTIONS[at] ? at : 'details';
  const to = (x) => go(`/p/${p.key}/settings/${x}`);
  if (!p.can.manage) {
    const boss = user(p.leadId);
    return (
      <Empty
        icon="lock"
        title={t('Only the admins of this project can change its settings')}
        text={boss ? t('Ask {name}, who leads it.', { name: boss.name }) : undefined}
      >
        <a class="btn" href={`#/p/${p.key}`}>
          {t('Back to the project')}
        </a>
      </Empty>
    );
  }
  const Body = {
    details: Details,
    people: People,
    welcome: Greeting,
    pages: Pages,
    client: Client,
    types: Types,
    workflow: Flow,
    board: Boards,
    fields: ProjectFields,
    components: Components,
    more: More,
  }[k];
  let g;
  return (
    <div class="setpage">
      {slim ? (
        <Pick
          class="setpick"
          value={k}
          options={Object.entries(SECTIONS).map(([id, [l, i, group]]) => ({
            id,
            label: t(l),
            node: <Icon n={i} s={17} />,
            group: t(group),
          }))}
          onChange={to}
          search={false}
        />
      ) : (
        <nav class="setnav" aria-label={t('Settings')}>
          {Object.entries(SECTIONS).map(([id, [l, i, group]]) => {
            const h = group !== g && (g = group);
            return [
              h && <h6 key={h}>{t(h)}</h6>,
              <a key={id} href={`#/p/${p.key}/settings/${id}`} class={cx(id === k && 'on')} aria-current={id === k ? 'page' : undefined}>
                <Icon n={i} s={17} />
                {t(l)}
              </a>,
            ];
          })}
          <a href={`#/p/${p.key}/rules`}>
            <Icon n="zap" s={17} />
            {t('Automation')}
          </a>
        </nav>
      )}
      <div class={cx('setbody', k === 'workflow' && 'wide_', k === 'board' && 'wider')}>
        <Body key={k} p={p} />
      </div>
    </div>
  );
}

/** Rows that can be dragged, or moved with the arrow keys, into another order. */
export function Sorted({ rows, onOrder, children, class: c }) {
  const put = (from, to) => {
    if (to < 0 || to >= rows.length || from === to) return;
    const l = [...rows],
      [x] = l.splice(from, 1);
    l.splice(to, 0, x);
    onOrder(l);
  };
  const lift = (e, n) =>
    drag(e, {
      el: e.currentTarget.closest('.srow'),
      handle: true,
      ids: [n],
      zone: '.sorted',
      item: '.srow',
      drop: (_z, before, after) => put(n, before != null ? before - (before > n ? 1 : 0) : after != null ? after + (after < n ? 1 : 0) : n),
    });
  return (
    <div class={cx('sorted rlist', c)}>
      {rows.map((x, n) => (
        <div class="srow rrow" key={x.id ?? n} data-id={n}>
          <button
            type="button"
            class="grab"
            aria-label={t('Move. Use the arrow keys.')}
            onPointerDown={(e) => lift(e, n)}
            onKeyDown={(e) => {
              const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
              if (d) {
                e.preventDefault();
                const el = e.currentTarget.closest('.sorted');
                put(n, n + d);
                setTimeout(() => el.querySelectorAll('.grab')[n + d]?.focus(), 30);
              }
            }}
          >
            <Icon n="grip-vertical" s={16} />
          </button>
          {children(x, n)}
        </div>
      ))}
    </div>
  );
}
/** A bar that stays in view while something is changed and not saved yet. */
export const SaveBar = ({ on, busy, onSave, onDrop, err }) =>
  on ? (
    <div class="savebar">
      {err ? <span class="bad-ink">{err}</span> : <span>{t('You have changes that are not saved.')}</span>}
      <span class="sp" />
      <Btn onClick={onDrop}>{t('Undo')}</Btn>
      <Btn kind="hot" busy={busy} onClick={onSave}>
        {t('Save')}
      </Btn>
    </div>
  ) : null;

// ---- details
const PICTURES = [
  'app-window',
  'smartphone',
  'globe',
  'server',
  'database',
  'cloud',
  'shopping-cart',
  'stethoscope',
  'dumbbell',
  'truck',
  'graduation-cap',
  'banknote',
  'megaphone',
  'palette',
  'shield',
  'rocket',
  'wrench',
  'chart-column',
  'message-square',
  'package',
  'life-buoy',
  'bot',
];
function Details({ p }) {
  const now = {
      name: p.name,
      key: p.key,
      description: p.description || '',
      leadId: p.leadId,
      color: p.color,
      icon: p.icon || null,
      kind: p.kind,
      estimate: p.estimate,
      defaultAssignee: p.defaultAssignee || 'none',
    },
    [f, set] = useState(now),
    [busy, setBusy] = useState(false),
    put = (x) => set({ ...f, ...x }),
    dirty = JSON.stringify(f) !== JSON.stringify(now);
  const save = async () => {
    if (
      f.key !== p.key &&
      !(await confirm(
        t('Change the key to {key}?', { key: f.key }),
        t('Every item gets the new key, like {key}-1. Old links, branches and commits keep working.', { key: f.key }),
        t('Change it'),
      ))
    )
      return;
    setBusy(true);
    const ok = await patch(p, f);
    setBusy(false);
    if (ok && f.key !== p.key) {
      await reboot();
      go(`/p/${f.key}/settings/details`, true);
    }
  };
  return (
    <>
      <Head title={t('Details')} />
      <div class="setform">
        <div class="iconrow">
          <Square p={{ ...p, ...f }} s={56} />
          <div>
            <Colors value={f.color} onChange={(color) => put({ color })} />
            <div class="pics" role="group" aria-label={t('Picture')}>
              {[null, ...PICTURES].map((n) => (
                <button
                  type="button"
                  key={n || 'letter'}
                  class={cx(f.icon === n && 'on')}
                  aria-pressed={f.icon === n}
                  aria-label={n || t('First letter')}
                  onClick={() => put({ icon: n })}
                >
                  {n ? <Icon n={n} s={17} /> : [...(f.name.trim() || 'P')][0].toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div class="two">
          <Row label={t('Name')} need>
            <Input value={f.name} onInput={(name) => put({ name })} maxLength={80} dir="auto" />
          </Row>
          <Row label={t('Key')} help={t('The start of every item number, like {key}.', { key: `${f.key || 'APP'}-12` })}>
            <Input
              value={f.key}
              class="mono"
              dir="ltr"
              onInput={(key) =>
                put({
                  key: key
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 10),
                })
              }
            />
          </Row>
        </div>
        <Row label={t('What it is about')}>
          <Area value={f.description} onInput={(description) => put({ description })} dir="auto" />
        </Row>
        <div class="two">
          <Row label={t('Project lead')}>
            <UserPick value={f.leadId} projectId={p.id} onChange={(leadId) => put({ leadId })} />
          </Row>
          <Row label={t('New items go to')}>
            <Pick
              value={f.defaultAssignee}
              options={[
                { id: 'none', label: t('Nobody, until someone takes them') },
                { id: 'lead', label: t('The project lead') },
              ]}
              onChange={(defaultAssignee) => put({ defaultAssignee })}
            />
          </Row>
        </div>
        <div class="two">
          <Row
            label={t('How the team works')}
            help={
              f.kind === 'scrum'
                ? t('Work is planned in sprints of a week or more, from a backlog.')
                : t('Work flows one item at a time, with limits on each column.')
            }
          >
            <Seg
              value={f.kind}
              options={[
                { id: 'scrum', label: t('Scrum') },
                { id: 'kanban', label: t('Kanban') },
              ]}
              onChange={(kind) => put({ kind })}
            />
          </Row>
          <Row label={t('Size of the work')} help={t('Boards, sprints and reports add it up.')}>
            <Seg
              value={f.estimate}
              options={[
                { id: 'points', label: t('Story points') },
                { id: 'time', label: t('Hours') },
              ]}
              onChange={(estimate) => put({ estimate })}
            />
          </Row>
        </div>
      </div>
      <SaveBar on={dirty} busy={busy} onSave={save} onDrop={() => set(now)} />
    </>
  );
}

// ---- people and what they may do
export const ROLES = {
  admin: [T('Admin@role'), T('Works in it and changes its settings')],
  member: [T('Member'), T('Creates, changes and moves items')],
  viewer: [T('Viewer'), T('Reads and comments')],
};
const roleOpts = () => Object.entries(ROLES).map(([id, [l, about]]) => ({ id, label: t(l), about: t(about) }));
const ACCESS = [
  ['open', 'globe', T('Open@access'), T('Everyone in the company sees it and works in it.')],
  ['limited', 'eye', T('Read for everyone'), T('Everyone sees it. Only the people below work in it.')],
  ['private', 'lock', T('Private'), T('Only the people below see it at all.')],
];
const DO = {
  create: T('Create items'),
  edit: T('Change items'),
  move: T('Change the status'),
  assign: T('Assign people'),
  comment: T('Comment'),
  log: T('Log time'),
  bulk: T('Change many items at once'),
  sprint: T('Plan, start and complete sprints'),
  release: T('Make and publish releases'),
  remove: T('Delete items'),
  automate: T('Change the automation rules'),
  manage: T('Change these settings'),
};
export const AccessPick = ({ value, onChange }) => (
  <div class="choice3" role="radiogroup" aria-label={t('Who can open it')}>
    {ACCESS.map(([id, icon, l, about]) => (
      <button
        type="button"
        role="radio"
        key={id}
        aria-checked={value === id}
        class={cx(value === id && 'on')}
        onClick={() => value !== id && onChange(id)}
      >
        <Icon n={icon} s={19} />
        <b>{t(l)}</b>
        <small>{t(about)}</small>
      </button>
    ))}
  </div>
);
function People({ p }) {
  const [adding, setAdding] = useState([]),
    [role, setRole] = useState('member');
  const list = [...p.members]
      .filter((m) => S.users.has(m.userId))
      .sort(
        (a, b) =>
          ['admin', 'member', 'viewer'].indexOf(a.role) - ['admin', 'member', 'viewer'].indexOf(b.role) ||
          user(a.userId).name.localeCompare(user(b.userId).name),
      ),
    in_ = new Set(list.map((m) => m.userId));
  const setMember = (userId, r) => attempt(() => api.post(`/projects/${p.id}/members`, { userId, role: r }));
  const add = async () => {
    for (const u of adding) if (!(await setMember(u, role))) return;
    toast(plural(adding.length, 'person added', 'people added'));
    setAdding([]);
  };
  return (
    <>
      <Head title={t('People and access')} />
      <h3 class="seth">{t('Who can open it')}</h3>
      <AccessPick value={p.access} onChange={(access) => patch(p, { access })} />
      <h3 class="seth">{t('People in this project')}</h3>
      <div class="flex mb">
        <div class="grow">
          <Pick
            multi
            search
            value={adding}
            placeholder={t('Choose people to add')}
            icon="user-plus"
            options={userOpts(null, false).filter((u) => !in_.has(u.id))}
            onChange={setAdding}
            empty={t('Everyone is here already.')}
          />
        </div>
        <Pick value={role} options={roleOpts()} onChange={setRole} />
        <Btn kind="hot" disabled={!adding.length} onClick={add}>
          {t('Add')}
        </Btn>
      </div>
      {list.length ? (
        <div class="rlist">
          {list.map((m) => {
            const u = user(m.userId);
            return (
              <div class="rrow" key={m.userId}>
                <Avatar u={u} size={34} tip={false} />
                <div class="rmain">
                  <b>{u.name}</b>
                  <small class="mut">{dots(u.title, u.id === p.leadId && t('Leads the project'), u.role === 'guest' && t('Guest'))}</small>
                </div>
                <Pick
                  small
                  class="rolepick"
                  value={m.role}
                  options={roleOpts()}
                  onChange={(r) => setMember(u.id, r)}
                  label={t('Role of {name}', { name: u.name })}
                />
                <Ib
                  n="x"
                  s={16}
                  label={t('Remove {name}', { name: u.name })}
                  onClick={async () => {
                    if (
                      u.id !== S.me.id ||
                      (await confirm(t('Leave this project?'), t('You may lose access to its settings.'), t('Leave'), { bad: true }))
                    )
                      setMember(u.id, null);
                  }}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <Empty small icon="users" title={t('Nobody is named here yet')} />
      )}
      <p class="help">{t('Admins of the whole site can always open every project.')}</p>
      <h3 class="seth">{t('Who may do what')}</h3>
      <table class="tbl settable">
        <tbody>
          {Object.entries(DO).map(([a, l]) => (
            <tr key={a}>
              <td>{t(l)}</td>
              <td class="end">
                <Pick
                  small
                  value={p.perms[a]}
                  disabled={a === 'manage'}
                  options={[
                    { id: 'viewer', label: t('Everyone who can open it') },
                    { id: 'member', label: t('Members and admins') },
                    { id: 'admin', label: t('Admins only') },
                  ]}
                  onChange={(r) => patch(p, { perms: { [a]: r } })}
                  label={t(l)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Levels p={p} />
    </>
  );
}
const levelText = (m) =>
  [
    m.reporter && t('Reporter'),
    m.assignee && t('Assignee'),
    ...(m.roles || []).map((r) => ({ admin: t('Project admins'), member: t('Members'), viewer: t('Viewers') })[r]),
    ...(m.teams || []).map((x) => team(x)?.name),
    ...(m.users || []).map((x) => user(x)?.name),
  ]
    .filter(Boolean)
    .join(t(', '));
function Levels({ p }) {
  return (
    <>
      <h3 class="seth flex">
        {t('Hidden items')}
        <span class="sp" />
        <Btn small icon="plus" onClick={() => show((done) => <LevelForm p={p} done={done} />)}>
          {t('Add a level')}
        </Btn>
      </h3>
      <p class="help mb">
        {t('Choose a level on an item, and only the people of that level see it: in lists, search, reports and notifications.')}
      </p>
      {p.levels.length > 0 && (
        <div class="rlist">
          {p.levels.map((l) => (
            <button type="button" class="rrow" key={l.id} onClick={() => show((done) => <LevelForm p={p} l={l} done={done} />)}>
              <Icon n="lock" s={18} />
              <div class="rmain">
                <b>{l.name}</b>
                <small class="mut">{levelText(l.members) || t('Nobody yet')}</small>
              </div>
              <Icon n="chevron-right" s={16} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
function LevelForm({ p, l, done }) {
  const m = l?.members || { reporter: true, roles: ['admin'] },
    [name, setName] = useState(l?.name || ''),
    [who, setWho] = useState([
      ...(m.reporter ? ['reporter'] : []),
      ...(m.assignee ? ['assignee'] : []),
      ...(m.roles || []).map((r) => `role:${r}`),
      ...(m.teams || []).map((x) => `team:${x}`),
      ...(m.users || []),
    ]);
  const save = async () => {
    const body = {
      name,
      members: {
        reporter: who.includes('reporter'),
        assignee: who.includes('assignee'),
        roles: who.filter((x) => String(x).startsWith('role:')).map((x) => x.slice(5)),
        teams: who.filter((x) => String(x).startsWith('team:')).map((x) => Number(x.slice(5))),
        users: who.filter((x) => typeof x === 'number'),
      },
    };
    if (
      await attempt(
        () => (l ? api.patch(`/projects/${p.id}/levels/${l.id}`, body) : api.post(`/projects/${p.id}/levels`, body)),
        t('Saved'),
      )
    )
      done();
  };
  return (
    <Dialog
      title={l ? l.name : t('Add a level')}
      width={480}
      onClose={() => done()}
      foot={
        <>
          {l && (
            <Btn
              kind="bad"
              onClick={async () => {
                if (
                  (await confirm(
                    t('Delete the level "{name}"?', { name: l.name }),
                    t('Items that use it have to change first.'),
                    t('Delete'),
                    { bad: true },
                  )) &&
                  (await attempt(() => api.del(`/projects/${p.id}/levels/${l.id}`)))
                )
                  done();
              }}
            >
              {t('Delete')}
            </Btn>
          )}
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!name.trim() || !who.length} onClick={save}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')}>
        <Input value={name} onInput={setName} placeholder={t('Money and contracts')} dir="auto" />
      </Row>
      <Row label={t('Who can see them')}>
        <Pick
          multi
          search
          value={who}
          placeholder={t('Choose who')}
          options={[
            { id: 'reporter', label: t('Reporter') },
            { id: 'assignee', label: t('Assignee') },
            { id: 'role:admin', label: t('Project admins') },
            { id: 'role:member', label: t('Members') },
            { id: 'role:viewer', label: t('Viewers') },
            ...S.teams.map((x) => ({ id: `team:${x.id}`, label: x.name, node: <TeamDot x={x} s={20} /> })),
            ...userOpts(p.id, false),
          ]}
          onChange={setWho}
        />
      </Row>
    </Dialog>
  );
}

// ---- which pages show, and in what order
function Pages({ p }) {
  const put = (tabs) => patch(p, { tabs }, null),
    off = Object.keys(TABS).filter((x) => !p.tabs.includes(x));
  return (
    <>
      <Head title={t('Pages and sprints')} about={t('Hide the pages this team does not use, and put the others in the order you like.')} />
      <Sorted rows={p.tabs.map((id) => ({ id }))} onOrder={(l) => put(l.map((x) => x.id))}>
        {(x) => (
          <>
            <Icon n={TABS[x.id][1]} s={18} />
            <b class="rmain">{t(TABS[x.id][0])}</b>
            <Switch on aria={t(TABS[x.id][0])} disabled={p.tabs.length < 2} onChange={() => put(p.tabs.filter((y) => y !== x.id))} />
          </>
        )}
      </Sorted>
      {off.length > 0 && (
        <>
          <h3 class="seth">{t('Hidden')}</h3>
          <div class="rlist">
            {off.map((x) => (
              <div class="rrow" key={x}>
                <Icon n={TABS[x][1]} s={18} />
                <span class="rmain mut">{t(TABS[x][0])}</span>
                <Switch on={false} aria={t(TABS[x][0])} onChange={() => put([...p.tabs, x])} />
              </div>
            ))}
          </div>
        </>
      )}
      {p.kind === 'scrum' && (
        <>
          <h3 class="seth">{t('Sprints')}</h3>
          <Switch
            on={!!p.options.parallelSprints}
            label={t('Let several sprints run at the same time')}
            about={t('For projects where more than one team works from the same backlog.')}
            onChange={(on) => patch(p, { options: { parallelSprints: on } })}
          />
        </>
      )}
    </>
  );
}

// ---- what a client sees
function Client({ p }) {
  const c = p.options.client || {},
    [note, setNote] = useState(c.note || ''),
    url = p.shareToken && `${location.origin}/s/${p.shareToken}`;
  return (
    <>
      <Head
        title={t('Page for a client')}
        about={t(
          'A page anyone with the link can open, without an account. It shows the progress of the big pieces and the release dates. It never shows names, comments, estimates or hidden items.',
        )}
      />
      <div class="setform">
        <Switch
          on={!!p.shareToken}
          label={t('The link is on')}
          about={p.shareToken ? t('Turn it off and the link stops working at once. Turning it on again makes a new link.') : undefined}
          onChange={(on) => attempt(() => api.post(`/projects/${p.id}/share`, { on }))}
        />
        {url && (
          <div class="copyrow mt">
            <input class="inp" readOnly value={url} dir="ltr" aria-label={t('Link')} onFocus={(e) => e.currentTarget.select()} />
            <Btn icon="copy" onClick={() => copy(url).then(() => toast(t('Link copied')))}>
              {t('Copy')}
            </Btn>
            <a class="btn" href={url} target="_blank" rel="noreferrer">
              {t('Open@do')}
            </a>
          </div>
        )}
        <div class="mt" />
        <Row label={t('A few words at the top')} help={t('For example what the next step is, or who to call.')}>
          <Area value={note} onInput={setNote} rows={3} dir="auto" />
        </Row>
        {note !== (c.note || '') && (
          <Btn kind="hot" class="mb" onClick={() => patch(p, { options: { client: { ...c, note } } })}>
            {t('Save')}
          </Btn>
        )}
        <Switch
          on={c.titles !== false}
          label={t('Show the titles of what is being done now')}
          about={t('Turn it off to show only counts, big pieces and releases.')}
          onChange={(titles) => patch(p, { options: { client: { ...c, titles } } })}
        />
      </div>
    </>
  );
}

// ---- types of items
export const TYPE_COLORS = ['#2f6fd0', '#3f8f29', '#c9372c', '#7c53c3', '#0b7a67', '#c25a1b', '#a37200', '#b3417a', '#54607a', '#0e7c86'];
const TYPE_ICONS = [
  'bookmark',
  'bug',
  'square-check',
  'zap',
  'lightbulb',
  'flame',
  'rocket',
  'wrench',
  'shield',
  'book-open',
  'palette',
  'database',
  'server',
  'smartphone',
  'globe',
  'file-text',
  'circle-question-mark',
  'life-buoy',
  'package',
  'target',
  'flag',
  'layers',
  'crown',
  'sparkles',
  'gem',
  'microscope',
  'test-tube',
  'git-merge',
  'list-checks',
  'inbox',
  'megaphone',
  'key-round',
];
const LEVELS = {
  4: T('Level 4: above everything'),
  3: T('Level 3: above the big goals'),
  2: T('Level 2: above epics'),
  1: T('Level 1: big pieces of work, like epics'),
  0: T('Normal items: what sits on the board'),
  [-1]: T('Under an item: subtasks'),
};
function Types({ p }) {
  const { items } = useProjectItems(p.id),
    n = useMemo(() => {
      const m = new Map();
      for (const i of items) m.set(i.typeId, (m.get(i.typeId) || 0) + 1);
      return m;
    }, [items]);
  const open = (x, level = 0) => show((done) => <TypeForm p={p} x={x} level={level} n={n.get(x?.id) || 0} done={done} />);
  return (
    <>
      <Head
        title={t('Types of items')}
        about={t('Each type has its own picture, its own starting text, and can have its own workflow and fields.')}
      >
        <Btn kind="hot" icon="plus" onClick={() => open(null)}>
          {t('Add a type')}
        </Btn>
      </Head>
      {[4, 3, 2, 1, 0, -1].map((lv) => {
        const l = p.types.filter((x) => x.level === lv);
        return (
          l.length > 0 && (
            <section key={lv}>
              <h3 class="seth">{t(LEVELS[lv])}</h3>
              <div class="rlist">
                {l.map((x) => (
                  <button type="button" class="rrow" key={x.id} onClick={() => open(x)}>
                    <TypeIcon x={x} s={24} tip={false} />
                    <div class="rmain">
                      <b>{x.name}</b>
                      <small class="mut">
                        {dots(
                          plural(n.get(x.id) || 0, 'item', 'items'),
                          p.workflows.length > 1 && t('Workflow: {name}', { name: flowFor(p.id, x.id)?.name }),
                          x.template && t('Has a starting text'),
                        )}
                      </small>
                    </div>
                    <Icon n="chevron-right" s={16} />
                  </button>
                ))}
              </div>
            </section>
          )
        );
      })}
    </>
  );
}
function TypeForm({ p, x, level, n, done }) {
  const [f, set] = useState({
      name: x?.name || '',
      icon: x?.icon || 'square-check',
      color: x?.color || TYPE_COLORS[0],
      level: x?.level ?? level,
      template: x?.template || '',
    }),
    [err, setErr] = useState(null),
    put = (y) => {
      setErr(null);
      set((g) => ({ ...g, ...y }));
    };
  const save = async () => {
    try {
      await (x
        ? api.patch(`/projects/${p.id}/types/${x.id}`, { name: f.name, icon: f.icon, color: f.color, template: f.template })
        : api.post(`/projects/${p.id}/types`, f));
      done();
    } catch (e) {
      setErr(errText(e, t));
    }
  };
  const drop = async () => {
    const others = p.types.filter((y) => y.level === x.level && y.id !== x.id);
    let to;
    if (n) {
      if (!others.length) {
        toast(t('There is no other type for its {n} items. Make one first.', { n }), { bad: true });
        return;
      }
      to = await show((d) => (
        <PickOther
          title={t('Delete {name}', { name: x.name })}
          text={t('{n} use this type. Choose the type they become.', { n: plural(n, 'item', 'items') })}
          options={typeOpts({ types: others })}
          done={d}
        />
      ));
      if (!to) return;
    } else if (!(await confirm(t('Delete {name}?', { name: x.name }), t('No item uses it.'), t('Delete'), { bad: true }))) return;
    if (await attempt(() => api.del(`/projects/${p.id}/types/${x.id}${to ? `?to=${to}` : ''}`), t('{name} was deleted', { name: x.name })))
      done();
  };
  return (
    <Dialog
      title={x ? x.name : t('Add a type')}
      width={620}
      onClose={() => done()}
      foot={
        <>
          {x && (
            <Btn kind="bad" onClick={drop}>
              {t('Delete')}
            </Btn>
          )}
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!f.name.trim()} onClick={save}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} err={err}>
        <div class="flex">
          <TypeIcon x={f} s={34} tip={false} />
          <div class="grow">
            <Input value={f.name} onInput={(name) => put({ name })} placeholder={t('Improvement')} maxLength={40} dir="auto" autofocus />
          </div>
        </div>
      </Row>
      <Row label={t('Picture')}>
        <div class="pics">
          {TYPE_ICONS.map((i) => (
            <button
              type="button"
              key={i}
              class={cx(f.icon === i && 'on')}
              aria-pressed={f.icon === i}
              aria-label={i}
              onClick={() => put({ icon: i })}
            >
              <Icon n={i} s={17} />
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('Colour')}>
        <Colors list={TYPE_COLORS} value={TYPE_COLORS.indexOf(f.color)} onChange={(k) => put({ color: TYPE_COLORS[k] })} />
      </Row>
      {!x && (
        <Row label={t('Where it sits')} help={t('This cannot change later.')}>
          <Pick
            value={f.level}
            options={[0, -1, 1, 2, 3, 4].map((id) => ({ id, label: t(LEVELS[id]) }))}
            onChange={(lv) => put({ level: lv })}
          />
        </Row>
      )}
      <Row
        label={t('Starting text')}
        help={t('It fills the description of every new item of this type, so people write what the team needs.')}
      >
        <Editor
          value={f.template}
          onChange={(template) => put({ template })}
          small
          min={90}
          placeholder={t('What happened, what should happen, and how to see it')}
        />
      </Row>
    </Dialog>
  );
}
export function PickOther({ title, text, options, done, yes = t('Delete'), bad = true, clear }) {
  const [v, set] = useState(options[0]?.id ?? null);
  return (
    <Dialog
      title={title}
      width={460}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind={bad ? 'bad hot' : 'hot'} disabled={v == null && !clear} onClick={() => done(v ?? 0)}>
            {yes}
          </Btn>
        </>
      }
    >
      <p class="say">{text}</p>
      <div class="full">
        <Pick value={v} options={options} onChange={set} />
      </div>
    </Dialog>
  );
}

// ---- boards
const SHOW = {
  epic: T('Epic'),
  priority: T('Priority'),
  points: T('Estimate'),
  assignee: T('Assignee'),
  pr: T('Pull request'),
  kids: T('Subtasks'),
  boxes: T('Check list'),
  tests: T('Tests'),
  labels: T('Labels'),
  due: T('Due date'),
  days: T('Days in the column'),
};
const LANES = {
  none: T('No groups'),
  assignee: T('Assignee'),
  epic: T('Epic'),
  priority: T('Priority'),
  type: T('Type'),
  parent: T('Subtasks under their item'),
};
const TINTED = { none: T('No colour'), priority: T('Priority'), type: T('Type'), epic: T('Epic'), assignee: T('Assignee') };
/** A box for a search, checked when the person leaves it. */
export function Query({ value, onChange, placeholder, err }) {
  const [bad, setBad] = useState(null);
  const check = async () => {
    if (!value?.trim()) return setBad(null);
    try {
      await api.post('/search/check', { jql: value });
      return setBad(null);
    } catch (e) {
      return setBad(errText(e, t));
    }
  };
  return (
    <>
      <Input
        value={value}
        class="mono"
        dir="ltr"
        spellcheck={false}
        placeholder={placeholder}
        aria-label={t('Search')}
        onInput={(v) => {
          setBad(null);
          onChange(v);
        }}
        onBlur={check}
      />
      {(bad || err) && <p class="err">{bad || err}</p>}
    </>
  );
}
function Boards({ p }) {
  const id = use(() => Number(S.route.q.b)),
    b = p.boards.find((x) => x.id === id) || p.boards[0];
  return <BoardForm key={`${b.id}.${p.statuses.length}`} p={p} b={b} />;
}
const plainBoard = (b) => ({
  name: b.name,
  jql: b.jql || '',
  columns: b.columns.map((c) => ({ name: c.name, statuses: [...c.statuses], min: c.min ?? null, max: c.max ?? null })),
  swimlane: b.swimlane || 'none',
  quick: (b.quick || []).map((q) => ({ ...q })),
  show: b.show?.length ? b.show : ['epic', 'priority', 'points', 'pr', 'assignee', 'kids', 'boxes', 'tests'],
  colorBy: b.colorBy || 'none',
  hideDoneAfter: b.hideDoneAfter ?? 14,
});
function BoardForm({ p, b }) {
  const now = plainBoard(b),
    [f, set] = useState(now),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(null),
    put = (x) => {
      setErr(null);
      set({ ...f, ...x });
    },
    dirty = JSON.stringify(f) !== JSON.stringify(now);
  const on = new Set(f.columns.flatMap((c) => c.statuses)),
    off = p.statuses.filter((s) => !on.has(s.id));
  const moveSt = (id, col) =>
      put({
        columns: f.columns.map((c, n) => ({
          ...c,
          statuses: n === col ? [...c.statuses.filter((s) => s !== id), id] : c.statuses.filter((s) => s !== id),
        })),
      }),
    colPut = (n, x) => put({ columns: f.columns.map((c, k) => (k === n ? { ...c, ...x } : c)) }),
    shift = (n, d) => {
      const l = [...f.columns],
        [x] = l.splice(n, 1);
      l.splice(n + d, 0, x);
      put({ columns: l });
    };
  const save = async () => {
    const empty = f.columns.find((c) => !c.statuses.length);
    if (empty) {
      setErr(t('The column "{name}" has no status. Drag one into it, or delete the column.', { name: empty.name }));
      return;
    }
    setBusy(true);
    try {
      for (const q of [f.jql, ...f.quick.map((x) => x.jql)]) if (q?.trim()) await api.post('/search/check', { jql: q });
      await api.patch(`/projects/${p.id}/boards/${b.id}`, f);
      toast(t('Saved'));
    } catch (e) {
      setErr(errText(e, t));
    }
    setBusy(false);
  };
  const chip = (id, col) => {
    const s = st(id);
    return (
      s && (
        <Menu
          key={id}
          button={(m) => (
            <button
              type="button"
              class={cx('pill bchip', s.cat)}
              {...m}
              onPointerDown={(e) =>
                drag(e, {
                  handle: true,
                  ids: [id],
                  zone: '.bczone',
                  item: '.bchip',
                  loose: true,
                  drop: (z) => moveSt(id, Number(z.dataset.col)),
                })
              }
            >
              <Icon n="grip-vertical" s={13} />
              {s.name}
            </button>
          )}
          items={[
            { head: t('Move it to') },
            ...f.columns.map((c, n) => n !== col && { icon: 'columns-3', label: c.name || t('Column'), onClick: () => moveSt(id, n) }),
            col >= 0 && { icon: 'eye-off', label: t('Hide it from the board'), onClick: () => moveSt(id, -1) },
          ]}
        />
      )
    );
  };
  return (
    <>
      <Head title={t('Boards')} about={t('Each board is a view of the same items: its own columns, filter and colours.')}>
        {p.boards.length > 1 && (
          <Pick value={b.id} options={p.boards.map((x) => ({ id: x.id, label: x.name }))} onChange={(id) => setQ({ b: id })} />
        )}
        <Btn
          icon="plus"
          onClick={async () => {
            const name = await prompt(t('New board'), { placeholder: t('Bugs only'), yes: t('Create') });
            if (!name) return;
            const r = await attempt(() => api.post(`/projects/${p.id}/boards`, { ...now, name }));
            if (r) {
              await reboot();
              setQ({ b: r.id });
            }
          }}
        >
          {t('New board')}
        </Btn>
      </Head>
      <div class="setform">
        <div class="two">
          <Row label={t('Name')}>
            <Input value={f.name} onInput={(name) => put({ name })} dir="auto" />
          </Row>
          <Row label={t('Only items that match')} help={t('Leave it empty to show everything in the project.')}>
            <Query value={f.jql} onChange={(jql) => put({ jql })} placeholder="type = Bug" />
          </Row>
        </div>
      </div>
      <h3 class="seth">{t('Columns')}</h3>
      <p class="help mb">{t('Drag statuses between the columns. A limit turns the column red when too much is in it at once.')}</p>
      <div class="bcols">
        {f.columns.map((c, n) => (
          <section class="bcol" key={n}>
            <header>
              <Input value={c.name} onInput={(name) => colPut(n, { name })} aria-label={t('Name of the column')} dir="auto" />
              <Menu
                align="end"
                button={(m) => <Ib n="ellipsis" s={16} label={t('More actions')} {...m} />}
                items={[
                  n > 0 && { icon: 'arrow-left', label: t('Move before'), onClick: () => shift(n, -1) },
                  n < f.columns.length - 1 && { icon: 'arrow-right', label: t('Move after'), onClick: () => shift(n, 1) },
                  f.columns.length > 1 && {
                    icon: 'trash-2',
                    bad: true,
                    label: t('Delete the column'),
                    about: c.statuses.length ? t('Its statuses go to the hidden ones.') : undefined,
                    onClick: () => put({ columns: f.columns.filter((_, k) => k !== n) }),
                  },
                ]}
              />
            </header>
            <div class="bczone" data-col={n}>
              {c.statuses.map((s) => chip(s, n))}
              {!c.statuses.length && <small class="mut">{t('Drag a status here')}</small>}
            </div>
            <footer>
              <label>
                {t('At least')}
                <input
                  class="inp"
                  type="number"
                  min="0"
                  value={c.min ?? ''}
                  onInput={(e) => colPut(n, { min: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}
                />
              </label>
              <label>
                {t('At most')}
                <input
                  class="inp"
                  type="number"
                  min="0"
                  value={c.max ?? ''}
                  onInput={(e) => colPut(n, { max: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}
                />
              </label>
            </footer>
          </section>
        ))}
        <button
          type="button"
          class="bcol addcol"
          onClick={() => put({ columns: [...f.columns, { name: t('New column'), statuses: [], min: null, max: null }] })}
        >
          <Icon n="plus" s={18} />
          {t('Add a column')}
        </button>
      </div>
      <div class="bczone hidden_" data-col={-1}>
        <b>{t('Not on the board')}</b>
        {off.map((s) => chip(s.id, -1))}
        {!off.length && <small class="mut">{t('Every status has a column.')}</small>}
      </div>
      <h3 class="seth">{t('Cards')}</h3>
      <div class="setform">
        <Row label={t('What a card shows')}>
          <div class="chips">
            {Object.entries(SHOW).map(([id, l]) => {
              const has = f.show.includes(id);
              return (
                <button
                  type="button"
                  key={id}
                  class={cx('chip pickable', has && 'on')}
                  aria-pressed={has}
                  onClick={() => put({ show: has ? f.show.filter((x) => x !== id) : [...f.show, id] })}
                >
                  {has && <Icon n="check" s={13} w={2.6} />}
                  {t(l)}
                </button>
              );
            })}
          </div>
        </Row>
        <div class="three">
          <Row label={t('Group the cards by')}>
            <Pick
              value={f.swimlane}
              options={Object.entries(LANES).map(([id, l]) => ({ id, label: t(l) }))}
              onChange={(swimlane) => put({ swimlane })}
            />
          </Row>
          <Row label={t('Colour on the edge')}>
            <Pick
              value={f.colorBy}
              options={Object.entries(TINTED).map(([id, l]) => ({ id, label: t(l) }))}
              onChange={(colorBy) => put({ colorBy })}
            />
          </Row>
          {p.kind === 'kanban' && (
            <Row label={t('Hide finished cards after')}>
              <Pick
                value={f.hideDoneAfter}
                options={[3, 7, 14, 30, 90].map((n) => ({ id: n, label: plural(n, 'day', 'days') }))}
                onChange={(hideDoneAfter) => put({ hideDoneAfter })}
              />
            </Row>
          )}
        </div>
      </div>
      <h3 class="seth flex">
        {t('Quick filters')}
        <span class="sp" />
        {f.quick.length < 12 && (
          <Btn small icon="plus" onClick={() => put({ quick: [...f.quick, { name: '', jql: '' }] })}>
            {t('Add a filter')}
          </Btn>
        )}
      </h3>
      <p class="help mb">{t('Buttons above the board that keep only the cards that match.')}</p>
      {f.quick.map((q, n) => (
        <div class="qrow" key={n}>
          <Input
            value={q.name}
            placeholder={t('Name')}
            aria-label={t('Name')}
            dir="auto"
            onInput={(name) => put({ quick: f.quick.map((x, k) => (k === n ? { ...x, name } : x)) })}
          />
          <div>
            <Query
              value={q.jql}
              placeholder="priority in (High, Highest)"
              onChange={(jql) => put({ quick: f.quick.map((x, k) => (k === n ? { ...x, jql } : x)) })}
            />
          </div>
          <Ib n="x" s={16} label={t('Remove')} onClick={() => put({ quick: f.quick.filter((_, k) => k !== n) })} />
        </div>
      ))}
      {p.boards.length > 1 && (
        <div class="mt">
          <Btn
            kind="bad"
            icon="trash-2"
            onClick={async () => {
              if (
                (await confirm(
                  t('Delete the board "{name}"?', { name: b.name }),
                  t('The items stay. Only this view goes away.'),
                  t('Delete'),
                  { bad: true },
                )) &&
                (await attempt(() => api.del(`/projects/${p.id}/boards/${b.id}`)))
              ) {
                await reboot();
                setQ({ b: null });
              }
            }}
          >
            {t('Delete this board')}
          </Btn>
        </div>
      )}
      <SaveBar
        on={dirty}
        busy={busy}
        err={err}
        onSave={save}
        onDrop={() => {
          set(now);
          setErr(null);
        }}
      />
    </>
  );
}

// ---- fields
export const FKINDS = {
  text: [T('Short text'), 'type'],
  long: [T('Long text'), 'text-align-start'],
  number: [T('Number'), 'hash'],
  date: [T('Date'), 'calendar'],
  select: [T('One choice'), 'circle-dot'],
  multi: [T('Several choices'), 'list-checks'],
  user: [T('Person'), 'user'],
  url: [T('Link'), 'link'],
  yes: [T('Yes or no'), 'toggle-right'],
};
/** Fields of one project, or of the whole company when there is no project. */
export function FieldList({ p, fields, title, about }) {
  const base = p ? `/projects/${p.id}/fields` : '/fields',
    open = (f) => show((done) => <FieldForm p={p} f={f} base={base} done={done} />);
  const order = async (l) => {
    for (const [n, f] of l.entries()) if (f.sort !== n && !(await attempt(() => api.patch(`${base}/${f.id}`, { sort: n })))) return;
    if (!p) reboot();
  };
  const line = (f) => (
    <button type="button" class="srowin" onClick={() => open(f)}>
      <Icon n={FKINDS[f.kind]?.[1]} s={18} />
      <div class="rmain">
        <b>
          {f.name}
          {f.required && <em class="needed">{t('Required')}</em>}
        </b>
        <small class="mut">
          {dots(
            t(FKINDS[f.kind]?.[0]),
            f.options?.length && commas(f.options),
            f.types?.length && t('Only for {types}', { types: commas(f.types.map((x) => ty(x)?.name)) }),
          )}
        </small>
      </div>
      <Icon n="chevron-right" s={16} />
    </button>
  );
  return (
    <>
      <Head title={title} about={about}>
        <Btn kind="hot" icon="plus" onClick={() => open(null)}>
          {t('Add a field')}
        </Btn>
      </Head>
      {fields.length ? (
        <Sorted rows={fields} onOrder={order}>
          {line}
        </Sorted>
      ) : (
        <Empty
          small
          icon="text-cursor-input"
          title={t('No extra fields yet')}
          text={t(
            'Items already have a priority, dates, labels, points and more. Add a field for anything else you want to keep, like the browser or the client.',
          )}
        />
      )}
    </>
  );
}
function ProjectFields({ p }) {
  return (
    <>
      <FieldList p={p} fields={p.fields} title={t('Fields')} about={t('Extra things to keep on the items of this project.')} />
      {S.fields.length > 0 && (
        <>
          <h3 class="seth">{t('Fields of the whole company')}</h3>
          <p class="help mb">
            {t('Every project has these too.')} {S.admin && <a href="#/admin/fields">{t('Change them')}</a>}
          </p>
          <div class="chips">
            {S.fields.map((f) => (
              <span class="chip" key={f.id}>
                <Icon n={FKINDS[f.kind]?.[1]} s={14} />
                {f.name}
              </span>
            ))}
          </div>
        </>
      )}
    </>
  );
}
function FieldForm({ p, f, base, done }) {
  const [x, set] = useState({
      name: f?.name || '',
      kind: f?.kind || 'text',
      help: f?.help || '',
      required: !!f?.required,
      types: f?.types || [],
      options: (f?.options || []).join('\n'),
    }),
    [err, setErr] = useState(null),
    put = (y) => {
      setErr(null);
      set({ ...x, ...y });
    },
    choice = ['select', 'multi'].includes(x.kind);
  const save = async () => {
    const body = {
      name: x.name,
      help: x.help,
      required: x.required,
      types: x.types,
      ...(choice
        ? {
            options: uniq(
              x.options
                .split('\n')
                .map((o) => o.trim())
                .filter(Boolean),
            ),
          }
        : {}),
      ...(f ? {} : { kind: x.kind }),
    };
    try {
      await (f ? api.patch(`${base}/${f.id}`, body) : api.post(base, body));
      if (!p) await reboot();
      done();
    } catch (e) {
      setErr(errText(e, t));
    }
  };
  return (
    <Dialog
      title={f ? f.name : t('Add a field')}
      width={540}
      onClose={() => done()}
      foot={
        <>
          {f && (
            <Btn
              kind="bad"
              onClick={async () => {
                if (
                  (await confirm(
                    t('Delete the field "{name}"?', { name: f.name }),
                    t('What people wrote in it is deleted from every item. This cannot be undone.'),
                    t('Delete'),
                    { bad: true, typed: f.name },
                  )) &&
                  (await attempt(() => api.del(`${base}/${f.id}`)))
                ) {
                  if (!p) await reboot();
                  done();
                }
              }}
            >
              {t('Delete')}
            </Btn>
          )}
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!x.name.trim() || (choice && !x.options.trim())} onClick={save}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} err={err}>
        <Input value={x.name} onInput={(name) => put({ name })} placeholder={t('Browser')} maxLength={60} dir="auto" autofocus />
      </Row>
      <Row label={t('Kind')} help={f ? t('The kind cannot change after the field is made.') : undefined}>
        <Pick
          value={x.kind}
          disabled={!!f}
          options={Object.entries(FKINDS).map(([id, [l, icon]]) => ({ id, label: t(l), node: <Icon n={icon} s={16} /> }))}
          onChange={(kind) => put({ kind })}
          search={false}
        />
      </Row>
      {choice && (
        <Row label={t('Choices')} help={t('One on each line.')}>
          <Area value={x.options} onInput={(options) => put({ options })} rows={4} dir="auto" />
        </Row>
      )}
      <Row label={t('A hint under it')}>
        <Input value={x.help} onInput={(help) => put({ help })} dir="auto" />
      </Row>
      {p && (
        <Row label={t('For these types only')}>
          <Pick
            multi
            value={x.types}
            options={typeOpts(p)}
            placeholder={t('All types')}
            onChange={(types) => put({ types })}
            clear={t('All types')}
          />
        </Row>
      )}
      <Switch
        on={x.required}
        label={t('Required')}
        about={t('Nobody can create an item without it.')}
        onChange={(required) => put({ required })}
      />
    </Dialog>
  );
}

// ---- components
function Components({ p }) {
  const { items } = useProjectItems(p.id),
    open = (c) => show((done) => <ComponentForm p={p} c={c} done={done} />);
  return (
    <>
      <Head
        title={t('Components')}
        about={t('The parts of the product, like the app, the website or the payments. An item can belong to more than one.')}
      >
        <Btn kind="hot" icon="plus" onClick={() => open(null)}>
          {t('Add a component')}
        </Btn>
      </Head>
      {p.components.length ? (
        <div class="rlist">
          {p.components.map((c) => (
            <button type="button" class="rrow" key={c.id} onClick={() => open(c)}>
              <Icon n="component" s={18} />
              <div class="rmain">
                <b>{c.name}</b>
                <small class="mut">
                  {dots(plural(items.filter((i) => i.components.includes(c.id)).length, 'item', 'items'), c.description)}
                </small>
              </div>
              {c.leadId && (
                <span class="person mut">
                  <Avatar id={c.leadId} size={24} />
                  {c.assign === 'lead' && <small>{t('Gets its new items')}</small>}
                </span>
              )}
              <Icon n="chevron-right" s={16} />
            </button>
          ))}
        </div>
      ) : (
        <Empty small icon="component" title={t('No components yet')} />
      )}
    </>
  );
}
function ComponentForm({ p, c, done }) {
  const [x, set] = useState({
      name: c?.name || '',
      description: c?.description || '',
      leadId: c?.leadId ?? null,
      assign: c?.assign || 'project',
    }),
    [err, setErr] = useState(null),
    put = (y) => {
      setErr(null);
      set({ ...x, ...y });
    };
  const save = async () => {
    try {
      await (c ? api.patch(`/projects/${p.id}/components/${c.id}`, x) : api.post(`/projects/${p.id}/components`, x));
      done();
    } catch (e) {
      setErr(errText(e, t));
    }
  };
  return (
    <Dialog
      title={c ? c.name : t('Add a component')}
      width={480}
      onClose={() => done()}
      foot={
        <>
          {c && (
            <Btn
              kind="bad"
              onClick={async () => {
                if (
                  (await confirm(t('Delete {name}?', { name: c.name }), t('It is taken off the items that have it.'), t('Delete'), {
                    bad: true,
                  })) &&
                  (await attempt(() => api.del(`/projects/${p.id}/components/${c.id}`)))
                )
                  done();
              }}
            >
              {t('Delete')}
            </Btn>
          )}
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!x.name.trim()} onClick={save}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} err={err}>
        <Input value={x.name} onInput={(name) => put({ name })} placeholder={t('Payments')} dir="auto" autofocus />
      </Row>
      <Row label={t('What it covers')}>
        <Input value={x.description} onInput={(description) => put({ description })} dir="auto" />
      </Row>
      <Row label={t('Who looks after it')}>
        <UserPick value={x.leadId} projectId={p.id} onChange={(leadId) => put({ leadId })} />
      </Row>
      <Switch
        on={x.assign === 'lead'}
        disabled={!x.leadId}
        label={t('Give its new items to this person')}
        onChange={(on) => put({ assign: on ? 'lead' : 'project' })}
      />
    </Dialog>
  );
}

// ---- copies, and the end of a project
function CopyForm({ p, sandbox, done }) {
  const [name, setName] = useState(sandbox ? t('{name} (sandbox)', { name: p.name }) : t('{name} copy', { name: p.name })),
    [key, setKey] = useState(''),
    [items, setItems] = useState(!!sandbox),
    [err, setErr] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const tm = setTimeout(
      () =>
        api.get(`/projects/key?name=${encodeURIComponent(sandbox ? `${p.key} X` : name)}`).then(
          (r) => setKey(r.key),
          () => {},
        ),
      250,
    );
    return () => clearTimeout(tm);
  }, [name]);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/projects/${p.id}/copy`, { name, key, items, sandbox: !!sandbox });
      await reboot();
      done();
      go(`/p/${S.projects.get(r.id)?.key || key}`);
      toast(sandbox ? t('Your sandbox is ready') : t('The copy is ready'));
    } catch (e) {
      setErr(errText(e, t));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={sandbox ? t('Make a sandbox') : t('Copy the project')}
      width={500}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} disabled={!name.trim() || !key} onClick={save}>
            {t('Create')}
          </Btn>
        </>
      }
    >
      <p class="say">
        {sandbox
          ? t(
              'A private copy to try a new workflow or rule on. Its automation is off until you turn it on, and nothing in it touches the real project.',
            )
          : t('The copy gets the same types, workflow, boards, fields, forms and rules.')}
      </p>
      <div class="two">
        <Row label={t('Name')} err={err}>
          <Input value={name} onInput={setName} dir="auto" />
        </Row>
        <Row label={t('Key')}>
          <Input
            value={key}
            class="mono"
            dir="ltr"
            onInput={(v) =>
              setKey(
                v
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 10),
              )
            }
          />
        </Row>
      </div>
      <Check on={items} onChange={setItems} label={t('Copy the items, sprints and releases too')} />
    </Dialog>
  );
}
function TemplateForm({ p, done }) {
  const [name, setName] = useState(p.name),
    [about, setAbout] = useState('');
  return (
    <Dialog
      title={t('Save as a template')}
      width={480}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn
            kind="hot"
            disabled={!name.trim()}
            onClick={async () => {
              if (
                await attempt(
                  () => api.post(`/projects/${p.id}/template`, { name, description: about }),
                  t('Saved. It is there when you make a new project.'),
                )
              )
                done();
            }}
          >
            {t('Save')}
          </Btn>
        </>
      }
    >
      <p class="say">{t('New projects can start the same way: types, workflow, boards, fields, forms and rules. No items are copied.')}</p>
      <Row label={t('Name')}>
        <Input value={name} onInput={setName} dir="auto" />
      </Row>
      <Row label={t('What it is good for')}>
        <Input value={about} onInput={setAbout} dir="auto" />
      </Row>
    </Dialog>
  );
}
function More({ p }) {
  const boxes = projects_(p);
  const line = (icon, title, about, btn) => (
    <div class="rrow" key={title}>
      <Icon n={icon} s={20} />
      <div class="rmain">
        <b>{title}</b>
        <small class="mut">{about}</small>
      </div>
      {btn}
    </div>
  );
  return (
    <>
      <Head title={t('Copy, archive, delete')} />
      <div class="rlist">
        {!p.sandboxOf &&
          line(
            'flask-conical',
            t('Make a sandbox'),
            t('Try a new workflow, board or rule on a copy before the team sees it.'),
            <Btn onClick={() => show((done) => <CopyForm p={p} sandbox done={done} />)}>{t('Make one')}</Btn>,
          )}
        {line(
          'copy',
          t('Copy the project'),
          t('Start another project that works the same way.'),
          <Btn onClick={() => show((done) => <CopyForm p={p} done={done} />)}>{t('Copy')}</Btn>,
        )}
        {line(
          'layout-template',
          t('Save as a template'),
          t('It shows in the list when someone makes a new project.'),
          <Btn onClick={() => show((done) => <TemplateForm p={p} done={done} />)}>{t('Save')}</Btn>,
        )}
        {line(
          'download',
          t('Take everything out'),
          t('Items, comments, history and settings in one file, or a table for Excel.'),
          <Menu
            align="end"
            button={(b) => (
              <Btn end="chevron-down" {...b}>
                {t('Export')}
              </Btn>
            )}
            items={[
              {
                icon: 'file-text',
                label: t('Table for Excel (CSV)'),
                onClick: () => {
                  location.href = `/api/export.csv?jql=${encodeURIComponent(`project = ${p.key} ORDER BY key`)}`;
                },
              },
              {
                icon: 'database',
                label: t('Everything (JSON)'),
                onClick: () => {
                  location.href = `/api/projects/${p.id}/export.json`;
                },
              },
            ]}
          />,
        )}
      </div>
      {boxes.length > 0 && (
        <>
          <h3 class="seth">{t('Its sandboxes')}</h3>
          <div class="rlist">
            {boxes.map((x) => (
              <a class="rrow" key={x.id} href={`#/p/${x.key}`}>
                <Square p={x} s={26} />
                <b class="rmain">{x.name}</b>
                <Icon n="chevron-right" s={16} />
              </a>
            ))}
          </div>
        </>
      )}
      <h3 class="seth">{t('Close the project')}</h3>
      <div class="rlist">
        {line(
          'archive',
          p.archivedAt ? t('Bring it back') : t('Archive'),
          p.archivedAt
            ? t('People can work in it again.')
            : t('It leaves the lists and nobody can change it. Everything in it stays, and you can bring it back.'),
          <Btn
            onClick={async () => {
              if (
                p.archivedAt ||
                (await confirm(t('Archive {name}?', { name: p.name }), t('You can bring it back at any time.'), t('Archive')))
              )
                attempt(
                  () => api.post(`/projects/${p.id}/archive`, { on: !p.archivedAt }),
                  p.archivedAt ? t('{name} is back', { name: p.name }) : t('{name} is archived', { name: p.name }),
                );
            }}
          >
            {p.archivedAt ? t('Bring it back') : t('Archive')}
          </Btn>,
        )}
        {(S.admin || p.sandboxOf) &&
          line(
            'trash-2',
            t('Delete for ever'),
            t('Every item, comment, file and report in it is gone. Only a backup can bring it back.'),
            <Btn
              kind="bad"
              onClick={async () => {
                if (
                  (await confirm(
                    t('Delete {name} for ever?', { name: p.name }),
                    t('{n} items and everything on them will be deleted. Archiving hides the project and keeps it.', {
                      n: num([...S.items.values()].filter((i) => i.projectId === p.id).length),
                    }),
                    t('Delete for ever'),
                    { bad: true, typed: p.name },
                  )) &&
                  (await attempt(
                    () => api.del(`/projects/${p.id}?name=${encodeURIComponent(p.name)}`),
                    t('{name} was deleted', { name: p.name }),
                  ))
                ) {
                  await reboot();
                  go('/projects');
                }
              }}
            >
              {t('Delete')}
            </Btn>,
          )}
      </div>
    </>
  );
}
const projects_ = (p) => [...S.projects.values()].filter((x) => x.sandboxOf === p.id && !x.archivedAt);
