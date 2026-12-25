// What slides over the page: search and commands, notifications, and the list of shortcuts.
import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  L,
  S,
  T,
  ago,
  api,
  applyLook,
  attempt,
  bump,
  cx,
  dayOfIso,
  finds,
  fmtDay,
  go,
  guest,
  mayAdd,
  norm,
  openItem,
  project,
  projects,
  setPref,
  t,
  today,
  use,
  user,
  view,
  plural,
} from './lib.js';
import { Avatar, Bones, Btn, Dialog, Empty, Ib, Icon, Kbd, Seg, show } from './ui.jsx';
import { Key, Square, Status, TypeIcon } from './bits.jsx';
import { create } from './create.jsx';
import { addDays } from '../shared/dates.js';

export const TABS = {
  summary: [T('Summary'), 'globe'],
  timeline: [T('Timeline'), 'chart-gantt'],
  backlog: [T('Backlog'), 'list-tree'],
  board: [T('Board'), 'columns-3'],
  calendar: [T('Calendar'), 'calendar'],
  reports: [T('Reports'), 'chart-column'],
  list: [T('List'), 'list'],
  tests: [T('Tests'), 'flask-conical'],
  releases: [T('Releases'), 'package'],
  forms: [T('Forms'), 'clipboard-list'],
  dev: [T('Development'), 'git-branch'],
};
export const setView = (x) => setPref('view', { ...view(), ...x });
export const setLang = async (lang) => {
  S.me = { ...S.me, lang };
  L.lang = lang;
  applyLook();
  await attempt(() => api.patch('/me', { lang }));
  location.reload();
};

// ---- search and commands
export const palette = (q = '') => {
  if (!document.querySelector('.palette')) show((done) => <Palette q0={q} done={done} />);
};
function commands() {
  const p = project(S.route.parts[0] === 'p' ? S.route.parts[1] : ''),
    v = view();
  return [
    ...(mayAdd() ? [{ icon: 'plus', label: t('Create an item'), hint: 'C', run: () => create() }] : []),
    { icon: 'circle-user-round', label: t('For you'), run: () => go('/') },
    { icon: 'git-pull-request', label: t('Reviews'), run: () => go('/reviews') },
    { icon: 'filter', label: t('Search all items'), run: () => go('/search') },
    ...(guest()
      ? []
      : [
          { icon: 'chart-gantt', label: t('Plans'), run: () => go('/plans') },
          { icon: 'layout-dashboard', label: t('Dashboards'), run: () => go('/dashboards') },
          { icon: 'goal', label: t('Goals'), run: () => go('/goals') },
          { icon: 'users', label: t('Teams'), run: () => go('/teams') },
        ]),
    ...(p ? p.tabs.map((x) => ({ icon: TABS[x][1], label: `${p.name}: ${t(TABS[x][0])}`, run: () => go(`/p/${p.key}/${x}`) })) : []),
    ...(p?.can.edit
      ? [{ icon: 'square-stack', label: `${p.name}: ${t('Estimate together')}`, run: () => go(`/p/${p.key}/estimate`) }]
      : []),
    ...(p?.can.manage ? [{ icon: 'settings-2', label: `${p.name}: ${t('Settings')}`, run: () => go(`/p/${p.key}/settings`) }] : []),
    ...(p?.can.automate ? [{ icon: 'zap', label: `${p.name}: ${t('Automation')}`, run: () => go(`/p/${p.key}/rules`) }] : []),
    {
      icon: v.theme === 'dark' ? 'sun' : 'moon',
      label: v.theme === 'dark' ? t('Light colours') : t('Dark colours'),
      run: () => setView({ theme: v.theme === 'dark' ? 'light' : 'dark' }),
    },
    {
      icon: 'palette',
      label: v.look === 'classic' ? t('Switch to the DigiTell look') : t('Switch to the classic look'),
      run: () => setView({ look: v.look === 'classic' ? 'digitell' : 'classic' }),
    },
    {
      icon: 'languages',
      label: L.lang === 'ar' ? 'Switch to English' : 'التحويل للعربي',
      words: 'arabic english language لغة',
      run: () => setLang(L.lang === 'ar' ? 'en' : 'ar'),
    },
    { icon: 'keyboard', label: t('Keyboard shortcuts'), hint: '?', run: () => help() },
    { icon: 'circle-user-round', label: t('My profile'), run: () => go('/me') },
    ...(S.admin ? [{ icon: 'settings', label: t('Admin'), run: () => go('/admin') }] : []),
  ];
}
function Palette({ q0, done }) {
  const [q, setQ] = useState(q0),
    [found, setFound] = useState([]),
    [busy, setBusy] = useState(false),
    [cur, setCur] = useState(0),
    box = useRef();
  const n = norm(q);
  useEffect(() => {
    if (!n) {
      setFound([]);
      return undefined;
    }
    setBusy(true);
    const tm = setTimeout(
      () =>
        api.get(`/find?q=${encodeURIComponent(q)}`).then(
          (r) => {
            setFound(r.items);
            setBusy(false);
          },
          () => setBusy(false),
        ),
      130,
    );
    return () => clearTimeout(tm);
  }, [q]);
  const [recent, setRecent] = useState([]);
  useEffect(() => {
    api.get('/home').then(
      (h) => setRecent(h.viewed.slice(0, 6)),
      () => {},
    );
  }, []);
  const rows = useMemo(() => {
    const has = (s) => norm(s).includes(n);
    const item = (i) => ({
      k: `i${i.id}`,
      node: (
        <>
          <TypeIcon id={i.typeId} />
          <Key i={i} link={false} />
          <span class="cut lb" dir="auto">
            {i.summary}
          </span>
          <Status id={i.statusId} />
        </>
      ),
      run: () => openItem(i.key),
    });
    const proj = (p) => ({
      k: `p${p.id}`,
      node: (
        <>
          <Square p={p} s={20} />
          <span class="lb">{p.name}</span>
          <span class="hint">{p.key}</span>
        </>
      ),
      run: () => go(`/p/${p.key}`),
    });
    const cmd = (c) => ({
      k: `c${c.label}`,
      node: (
        <>
          <Icon n={c.icon} s={17} />
          <span class="lb">{c.label}</span>
          {c.hint && <Kbd>{c.hint}</Kbd>}
        </>
      ),
      run: c.run,
    });
    if (!n)
      return [
        recent.length && { head: t('Viewed lately') },
        ...recent.map(item),
        { head: t('Projects') },
        ...projects().slice(0, 6).map(proj),
        { head: t('Do something') },
        ...commands().slice(0, 4).map(cmd),
      ].filter(Boolean);
    const ps = projects()
        .filter((p) => finds(`${p.name} ${p.key}`, q))
        .slice(0, 5),
      cs = commands()
        .filter((c) => has(`${c.label} ${c.words || ''}`))
        .slice(0, 6),
      us = [...S.users.values()].filter((u) => u.active && finds(u.name, q)).slice(0, 4),
      fs = S.filters.filter((f) => has(f.name)).slice(0, 4);
    return [
      found.length && { head: t('Items') },
      ...found.map(item),
      ps.length && { head: t('Projects') },
      ...ps.map(proj),
      us.length && { head: t('People') },
      ...us.map((u) => ({
        k: `u${u.id}`,
        node: (
          <>
            <Avatar u={u} size={22} tip={false} />
            <span class="lb">{u.name}</span>
            <span class="hint">{u.title}</span>
          </>
        ),
        run: () => go(`/people/${u.id}`),
      })),
      fs.length && { head: t('Filters') },
      ...fs.map((f) => ({
        k: `f${f.id}`,
        node: (
          <>
            <Icon n="filter" s={17} />
            <span class="lb">{f.name}</span>
          </>
        ),
        run: () => go(`/search?filter=${f.id}`),
      })),
      cs.length && { head: t('Do something') },
      ...cs.map(cmd),
      { head: t('Or') },
      {
        k: 'all',
        node: (
          <>
            <Icon n="search" s={17} />
            <span class="lb">{t('Search all items for "{q}"', { q: q.trim() })}</span>
          </>
        ),
        run: () => go(`/search?text=${encodeURIComponent(q.trim())}`),
      },
      {
        k: 'new',
        node: (
          <>
            <Icon n="plus" s={17} />
            <span class="lb">{t('Create "{name}"', { name: q.trim() })}</span>
          </>
        ),
        run: () => create({ summary: q.trim() }),
      },
    ].filter(Boolean);
  }, [q, found, recent, S.projects]);
  const live = rows.filter((r) => !r.head),
    at = Math.min(cur, live.length - 1);
  useEffect(() => setCur(0), [q]);
  useEffect(() => {
    box.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  }, [at]);
  const run = (r) => {
    done();
    r?.run();
  };
  let k = -1;
  return (
    <Dialog plain label={t('Search')} width={680} class="palette" onClose={() => done()}>
      <label class="find">
        <Icon n="search" s={18} />
        <input
          autofocus
          value={q}
          placeholder={t('Search items, projects and people, or type a command')}
          aria-label={t('Search')}
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCur(Math.min(at + 1, live.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setCur(Math.max(0, at - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(live[at]);
            }
          }}
        />
        {busy && <i class="spin" />}
        <Kbd>Esc</Kbd>
      </label>
      <div class="opts" ref={box}>
        {rows.map((r) => {
          if (r.head) return <h6 key={`h${r.head}`}>{r.head}</h6>;
          k++;
          const me = k;
          return (
            <button
              type="button"
              key={r.k}
              tabIndex={-1}
              class={cx(me === at && 'cur')}
              onPointerMove={() => me !== cur && setCur(me)}
              onClick={() => run(r)}
            >
              {r.node}
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

// ---- notifications
const what = (n) => {
  const d = n.data || {};
  switch (n.kind) {
    case 'assigned':
      return t('assigned this to you');
    case 'mention':
      return t('mentioned you');
    case 'comment':
      return t('commented');
    case 'status':
      return t('moved it from {from} to {to}', d);
    case 'updated':
      return (d.changes || [])
        .map(([f, , b]) =>
          b
            ? t('changed {field} to {value}', { field: t(FIELD[f] || f).toLowerCase(), value: f === 'due' ? fmtDay(b) : t(b) })
            : t('cleared {field}', { field: t(FIELD[f] || f).toLowerCase() }),
        )
        .join(t(', '));
    case 'approval':
      return t('needs your approval');
    case 'approval_done':
      return d.state === 'approved' ? t('was approved') : t('was declined');
    case 'released':
      return t('released {name}', d);
    case 'rule':
      return d.text || t('An automation rule sent this');
    case 'rule_failed':
      return t('The rule "{name}" failed', { name: d.name || d.rule });
    case 'round':
      return t('gave you {n} in {name}', { n: plural(d.n || 1, 'test', 'tests'), name: d.name });
    case 'review':
      return t('asked you to review {title}', { title: d.title || `#${d.num || ''}` });
    default:
      return '';
  }
};
export const FIELD = {
  due: T('Due date'),
  start: T('Start date'),
  priority: T('Priority'),
  sprint: T('Sprint'),
  release: T('Release'),
  status: T('Status'),
  assignee: T('Assignee'),
  reporter: T('Reporter'),
  points: T('Story points'),
  estimate: T('Time estimate'),
  time: T('Time estimate'),
  remaining: T('Time left'),
  type: T('Type'),
  parent: T('Parent'),
  summary: T('Title'),
  description: T('Description'),
  labels: T('Labels'),
  component: T('Components'),
  affects: T('Affects'),
  flagged: T('Flag'),
  team: T('Team'),
  security: T('Who can see it'),
  resolution: T('How it ended'),
  color: T('Colour'),
  link: T('Link'),
  file: T('File'),
  archived: T('Archived'),
  approval: T('Approval'),
  project: T('Project'),
  comment: T('Comment'),
  created: T('Created'),
  rank: T('Order'),
  worklog: T('Time spent'),
};
const ICON = {
  approval: 'stamp',
  approval_done: 'stamp',
  released: 'package',
  rule: 'zap',
  rule_failed: 'triangle-alert',
  review: 'git-pull-request',
};
export function Notes({ onClose, page }) {
  const [tab, setTab] = useState('unread'),
    [list, setList] = useState(null),
    [more, setMore] = useState(false),
    ref = useRef();
  const unread = use(() => S.me.unread);
  const url = (before) =>
    `/notes?${tab === 'unread' ? 'unread=1' : ''}${tab === 'direct' ? 'kinds=assigned,mention,approval,review,round' : ''}${before ? `&before=${before}` : ''}`;
  const load = () =>
    api.get(url()).then(
      (l) => {
        setList(l);
        setMore(l.length === 40);
      },
      () => setList([]),
    );
  useEffect(() => {
    setList(null);
  }, [tab]);
  useEffect(() => {
    load();
  }, [tab, unread]);
  useEffect(() => {
    if (page) return undefined;
    const out = (e) => {
        if (!ref.current?.contains(e.target) && !e.target.closest('.bellbtn,.pop,.veil')) onClose();
      },
      esc = (e) => {
        if (e.key === 'Escape') onClose();
      };
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', out);
      removeEventListener('keydown', esc);
    };
  }, []);
  const read = (ids, on = true) => {
    setList((l) => l?.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, readAt: on ? n.readAt || 'now' : null } : n)));
    S.me = { ...S.me, unread: ids === 'all' ? 0 : Math.max(0, S.me.unread + (on ? -1 : 1) * ids.length) };
    bump();
    attempt(() => api.post('/notes/read', { ids, on }));
  };
  const open = (n) => {
    if (!n.readAt) read([n.id]);
    if (!page) onClose();
    if (n.key) openItem(n.key);
    else if (n.kind === 'round') go(`/p/${S.projects.get(n.data.projectId)?.key}/tests/rounds/${n.data.roundId}`);
    else if (n.data?.url) window.open(n.data.url, '_blank');
  };
  let day;
  const names = { [today()]: t('Today'), [addDays(today(), -1)]: t('Yesterday') };
  const body = (
    <>
      <header>
        {page ? <h1>{t('Notifications')}</h1> : <h2>{t('Notifications')}</h2>}
        <span class="sp" />
        {unread > 0 && (
          <button type="button" class="link" onClick={() => read('all')}>
            {t('Mark all as read')}
          </button>
        )}
        {!page && <Ib n="x" label={t('Close')} onClick={onClose} />}
      </header>
      <Seg
        value={tab}
        onChange={setTab}
        label={t('Show')}
        options={[
          { id: 'unread', label: `${t('Unread')}${unread ? ` ${unread}` : ''}` },
          { id: 'direct', label: t('For me') },
          { id: 'all', label: t('All') },
        ]}
      />
      <div class="noteslist">
        {!list ? (
          <Bones n={6} h={46} />
        ) : !list.length ? (
          <Empty
            small
            icon="bell"
            title={tab === 'unread' ? t('Nothing new') : t('Nothing yet')}
            text={t('When someone mentions you, assigns you or answers you, it shows here.')}
          />
        ) : (
          list.map((n) => {
            const d = dayOfIso(n.at),
              h = d !== day;
            day = d;
            return [
              h && <h6 key={d}>{names[d] || fmtDay(d)}</h6>,
              <div key={n.id} class={cx('noterow', !n.readAt && 'new')} onClick={() => open(n)}>
                {n.actorId && !ICON[n.kind] ? (
                  <Avatar id={n.actorId} size={32} tip={false} />
                ) : (
                  <span class="nicon">
                    <Icon n={ICON[n.kind] || 'bell'} s={17} />
                  </span>
                )}
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(n);
                  }}
                >
                  <p>
                    <b>{n.actorId ? user(n.actorId)?.name : ''}</b> {what(n)} <small>{ago(n.at)}</small>
                  </p>
                  {n.data?.text && n.kind !== 'rule' && <q dir="auto">{n.data.text}</q>}
                  {n.key && (
                    <span class="noteitem">
                      <TypeIcon id={n.typeId} s={15} />
                      <span class="key">{n.key}</span>
                      <span class="cut" dir="auto">
                        {n.summary}
                      </span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  class="dotbtn"
                  aria-label={n.readAt ? t('Mark as unread') : t('Mark as read')}
                  data-tip={n.readAt ? t('Mark as unread') : t('Mark as read')}
                  onClick={(e) => {
                    e.stopPropagation();
                    read([n.id], !n.readAt);
                  }}
                >
                  <i />
                </button>
              </div>,
            ];
          })
        )}
        {more && (
          <Btn
            small
            onClick={async () => {
              const l = await api.get(url(list.at(-1).id));
              setList([...list, ...l]);
              setMore(l.length === 40);
            }}
          >
            {t('Show older')}
          </Btn>
        )}
      </div>
    </>
  );
  return page ? (
    <div class="page narrow notes full">{body}</div>
  ) : (
    createPortal(
      <aside class="notes" ref={ref} aria-label={t('Notifications')}>
        {body}
      </aside>,
      document.body,
    )
  );
}

// ---- help
export const KEYS = [
  ['C', T('Create an item')],
  ['Ctrl K', T('Search and commands')],
  ['/', T('Find on this page')],
  ['G H', T('Go to For you')],
  ['G B', T('Go to the board')],
  ['G L', T('Go to the backlog')],
  ['J K', T('Next and previous item')],
  ['Enter', T('Open the chosen item')],
  ['A', T('Assign')],
  ['I', T('Assign to me')],
  ['S', T('Change status')],
  ['P', T('Change priority')],
  ['X', T('Select for a group change')],
  ['P F B S', T('In a round of tests: passed, failed, blocked, skipped')],
  ['M', T('Write a comment')],
  ['[', T('Hide or show the side menu')],
  ['?', T('This list')],
];
export const help = () => {
  if (!document.querySelector('.keys'))
    show((done) => (
      <Dialog title={t('Keyboard shortcuts')} width={620} class="keys" onClose={() => done()}>
        <div class="keylist">
          {KEYS.map(([k, l]) => (
            <div key={k}>
              <span>{t(l)}</span>
              <span>
                {k.split(' ').map((x) => (
                  <Kbd key={x}>{x}</Kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
        <h3 class="mt">{t('Shorthand in titles')}</h3>
        <div class="keylist one">
          {[
            [T('@nour'), T('Assign to someone')],
            [T('!high'), T('Priority: !highest, !high, !medium, !low, !lowest')],
            [T('#bug'), T('A type of item, or a label')],
            [T('3 points'), T('Estimate')],
            [T('tomorrow'), T('Due date: today, tomorrow, or "by Thursday"')],
          ].map(([k, l]) => (
            <div key={k}>
              <span>{t(l)}</span>
              <Kbd>{t(k)}</Kbd>
            </div>
          ))}
        </div>
      </Dialog>
    ));
};
