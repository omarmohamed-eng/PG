// The frame around every page, in two looks: Classic (menu at the side) and DigiTell (menu on top, projects at the side).
import { useEffect, useRef, useState } from 'preact/hooks';
import logo from './img/logo.png';
import logoDark from './img/logo-dark.png';
import {
  L,
  S,
  T,
  api,
  appName,
  attempt,
  brand,
  bump,
  cx,
  fmtMin,
  go,
  itemByKey,
  mayAdd,
  num,
  openItem,
  opens,
  pref,
  project,
  projects,
  setQ,
  st,
  t,
  toast,
  use,
  useLocal,
  usePhone,
  useTight,
  view,
} from './lib.js';
import { Avatar, Btn, Drop, Ib, Icon, MenuList, Menu, Seg } from './ui.jsx';
import { Line, Square, can, openList, save } from './bits.jsx';
import { create } from './create.jsx';
import { Notes, TABS, help, palette, setLang, setView } from './panels.jsx';
import { pickItem } from './bulk.jsx';

export const Logo = ({ h = 29 }) => {
  const own = brand().logo;
  return (
    <span class="logo" style={{ '--h': `${h}px` }}>
      {own ? (
        <img class="own" src={own} alt={brand().company} height={h} />
      ) : (
        <>
          <img class="lt" src={logo} alt="DigiTell" height={h} />
          <img class="dk" src={logoDark} alt="DigiTell" height={h} />
        </>
      )}
      <b>{appName()}</b>
    </span>
  );
};
/** The pages of the company. Each person picks which of them stand in the menu, and in which order. The others are under More. */
export const PAGES = [
  ['/plans', T('Plans'), 'chart-gantt'],
  ['/filters', T('Filters'), 'filter'],
  ['/dashboards', T('Dashboards'), 'layout-dashboard'],
  ['/goals', T('Goals'), 'goal'],
  ['/teams', T('Teams'), 'users'],
  ['/reviews', T('Reviews'), 'git-pull-request'],
  ['/time', T('Timesheet'), 'timer'],
  ['/people', T('People'), 'circle-user-round'],
  ['/rules', T('Rules for all projects'), 'zap'],
];
export const USUAL = ['/plans', '/filters', '/dashboards', '/goals', '/teams', '/reviews'];
export const myMenu = () => {
  const may = PAGES.filter(([to]) => opens(to)),
    want = pref('menu') || (view().look === 'digitell' ? USUAL : USUAL.slice(0, 5)),
    shown = want.map((to) => may.find((x) => x[0] === to)).filter(Boolean);
  return { shown, more: may.filter((x) => !shown.includes(x)) };
};
const moreItems = (more) => [
  ...more.map(([to, l, icon]) => ({ icon, label: t(l), onClick: () => go(to) })),
  S.admin && { icon: 'building-2', label: t('Company settings'), onClick: () => go('/admin') },
  '-',
  { icon: 'list-checks', label: t('Change this menu'), onClick: () => go('/me/menu') },
];
const isAt = (to, path) =>
  to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`) || (to === '/filters' && path === '/search');
/** Is this the menu line of the open page? A page that is not in the menu lights its nearest one. */
const lit = (to, path, list) => isAt(to, path) || (to === '/teams' && isAt('/people', path) && !list.some((x) => x[0] === '/people'));
const look = () => use(() => view().look);

function Timer() {
  const tm = use(() => S.me.timer),
    [, tick] = useState(0);
  useEffect(() => {
    if (!tm) return undefined;
    const i = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(i);
  }, [tm]);
  if (!tm) return null;
  const min = Math.max(1, Math.round((Date.now() - Date.parse(tm.at)) / 6e4));
  const stop = async (keep) => {
    const note = keep ? '' : undefined;
    const r = await attempt(() => api.del(`/timer?save=${keep ? 1 : 0}${note ? `&note=${encodeURIComponent(note)}` : ''}`));
    if (r) {
      S.me = { ...S.me, timer: null };
      bump();
      toast(keep ? t('{time} added to {key}', { time: fmtMin(r.minutes), key: tm.key }) : t('Timer thrown away'));
    }
  };
  return (
    <Menu
      button={(p) => (
        <button type="button" class="timer" {...p}>
          <Icon n="timer" s={16} />
          <b>{fmtMin(min)}</b>
          <span class="cut">{tm.key}</span>
        </button>
      )}
      items={[
        { head: tm.summary },
        { icon: 'square', label: t('Stop and save {time}', { time: fmtMin(min) }), onClick: () => stop(true) },
        { icon: 'arrow-up-right', label: t('Open {key}', { key: tm.key }), onClick: () => openItem(tm.key) },
        { icon: 'trash-2', label: t('Stop without saving'), bad: true, onClick: () => stop(false) },
      ]}
    />
  );
}
export function meMenu(close) {
  const v = view();
  return (
    <>
      <div class="mehead">
        <Avatar u={S.me} size={40} tip={false} />
        <div>
          <b>{S.me.name}</b>
          <small>{S.me.email}</small>
        </div>
      </div>
      <MenuList
        close={close}
        items={[
          { icon: 'circle-user-round', label: t('Profile and settings'), onClick: () => go('/me') },
          { icon: 'bell', label: t('Notifications'), onClick: () => go('/notifications') },
          '-',
          {
            icon: v.theme === 'dark' ? 'moon' : v.theme === 'auto' ? 'monitor' : 'sun',
            label: t('Colours'),
            hint: t({ dark: T('Dark'), auto: T('Same as device'), light: T('Light') }[v.theme]),
            sub: [
              ['light', T('Light'), 'sun'],
              ['dark', T('Dark'), 'moon'],
              ['auto', T('Same as device'), 'monitor'],
            ].map(([id, l, icon]) => ({ icon, label: t(l), on: v.theme === id, onClick: () => setView({ theme: id }) })),
          },
          {
            icon: 'palette',
            label: t('Look'),
            hint: v.look === 'classic' ? t('Classic') : 'DigiTell',
            sub: [
              ['classic', t('Classic')],
              ['digitell', 'DigiTell'],
            ].map(([id, l]) => ({ label: l, on: v.look === id, onClick: () => setView({ look: id }) })),
          },
          {
            icon: 'languages',
            label: t('Language'),
            hint: L.lang === 'ar' ? 'العربية' : 'English',
            sub: [
              ['en', 'English'],
              ['ar', 'العربية'],
            ].map(([id, l]) => ({ label: l, on: L.lang === id, onClick: () => setLang(id) })),
          },
          { icon: 'keyboard', label: t('Keyboard shortcuts'), hint: '?', onClick: help },
          S.demo && { icon: 'users', label: t('Try as someone else'), onClick: () => api.post('/logout').then(() => location.reload()) },
          '-',
          {
            icon: 'log-out',
            label: t('Sign out'),
            onClick: () =>
              api.post('/logout').then(() => {
                location.hash = '';
                location.reload();
              }),
          },
        ]}
      />
    </>
  );
}
function Top({ toggle, phone, tight, over }) {
  const [notes, setNotes] = useState(false),
    me = use(() => S.me),
    lk = look(),
    p = use(() => project(S.route.parts[0] === 'p' ? S.route.parts[1] : ''));
  useEffect(() => {
    const f = () => setNotes(true);
    addEventListener('sprint:notes', f);
    return () => removeEventListener('sprint:notes', f);
  }, []);
  const seg = (
    <Seg
      value={lk}
      onChange={(x) => setView({ look: x })}
      label={t('Look')}
      options={[
        { id: 'digitell', label: 'DigiTell' },
        { id: 'classic', label: t('Classic') },
      ]}
    />
  );
  const createBtn = use(mayAdd) && (
    <Btn kind="hot" icon="plus" class="createbtn" onClick={() => create()}>
      {t('Create')}
    </Btn>
  );
  return (
    <header class="top">
      <Ib n={over ? 'menu' : 'panel-left'} s={19} label={t('Side menu')} onClick={toggle} />
      <a href="#/" class="homelink">
        <Logo h={lk === 'digitell' ? 32 : 29} />
      </a>
      {!phone && (
        <>
          <button type="button" class="search" onClick={() => palette()}>
            <Icon n="search" s={16} />
            <span class="cut">{lk === 'digitell' ? t('Search items, or type a command') : t('Search')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          {lk === 'classic' && createBtn}
        </>
      )}
      <span class="sp" />
      <Timer />
      {!tight && seg}
      {!phone && lk === 'digitell' && createBtn}
      {phone && <Ib n="search" s={20} label={t('Search')} onClick={() => palette()} />}
      <Ib n="bell" s={19} class="bellbtn" label={t('Notifications')} badge={me.unread} onClick={() => setNotes(!notes)} />
      {!phone && (
        <>
          <Ib n="circle-question-mark" s={19} label={t('Help')} onClick={help} />
          <Menu
            align="end"
            button={(x) => <Ib n="settings" s={19} label={t('Settings')} {...x} />}
            items={[
              p &&
                p.can.manage && {
                  icon: 'settings-2',
                  label: t('{name} settings', { name: p.name }),
                  onClick: () => go(`/p/${p.key}/settings`),
                },
              p &&
                p.can.automate && { icon: 'zap', label: t('{name} automation', { name: p.name }), onClick: () => go(`/p/${p.key}/rules`) },
              p && (p.can.manage || p.can.automate) && '-',
              { icon: 'circle-user-round', label: t('My settings'), onClick: () => go('/me') },
              S.admin && { icon: 'users', label: t('People and access'), onClick: () => go('/admin/people') },
              S.admin && { icon: 'building-2', label: t('Company settings'), onClick: () => go('/admin') },
            ]}
          />
        </>
      )}
      <Drop
        align="end"
        button={(x) => (
          <button type="button" class="mebtn" aria-label={t('My account')} {...x}>
            <Avatar u={me} size={phone ? 30 : 32} tip={false} />
          </button>
        )}
      >
        {(close) => meMenu(close)}
      </Drop>
      {notes && <Notes onClose={() => setNotes(false)} />}
    </header>
  );
}

// ---- side menus
const Nav = ({ to, icon, children, on, onClick, inn, end, pic }) => (
  <a class={cx('r', on && 'on', inn && 'in')} href={`#${to}`} aria-current={on ? 'page' : undefined} onClick={onClick}>
    {icon && <Icon n={icon} s={17} />}
    {pic}
    <span class="cut">{children}</span>
    {end}
  </a>
);
function Fly({ icon, label, load, empty }) {
  return (
    <Drop
      side="right"
      width={380}
      button={(p) => (
        <button type="button" class="r" {...p}>
          <Icon n={icon} s={17} />
          <span class="cut">{label}</span>
        </button>
      )}
    >
      {(close) => <FlyList load={load} empty={empty} close={close} label={label} />}
    </Drop>
  );
}
function FlyList({ load, empty, close, label }) {
  const [d, set] = useState(null);
  useEffect(() => {
    load().then(set, () => set({ items: [], projects: [] }));
  }, []);
  return (
    <div class="fly">
      <h6>{label}</h6>
      {!d ? (
        <p class="mut">{t('Loading')}</p>
      ) : (
        <>
          {d.projects?.map((p) => (
            <a key={p.id} class="line" href={`#/p/${p.key}`} onClick={() => close()}>
              <Square p={p} s={20} />
              <span class="cut">{p.name}</span>
            </a>
          ))}
          {d.items.map((i) => (
            <Line
              key={i.id}
              i={i}
              face={false}
              onClick={() => {
                close();
                openItem(i.key);
              }}
            />
          ))}
          {!d.items.length && !d.projects?.length && <p class="mut">{empty}</p>}
        </>
      )}
    </div>
  );
}
export const projMenu = (p) => {
  const star = S.me.stars.some((s) => s.kind === 'project' && s.id === p.id);
  return [
    { icon: 'star', label: star ? t('Remove from starred') : t('Add to starred'), onClick: () => toggleStar('project', p.id) },
    p.can.create && { icon: 'plus', label: t('Create an item here'), onClick: () => create({ projectId: p.id }) },
    p.can.manage && { icon: 'settings-2', label: t('Settings'), onClick: () => go(`/p/${p.key}/settings`) },
    p.can.automate && { icon: 'zap', label: t('Automation'), onClick: () => go(`/p/${p.key}/rules`) },
  ];
};
export async function toggleStar(kind, id) {
  const r = await attempt(() => api.post(`/stars/${kind}/${id}`));
  if (r) {
    S.me = { ...S.me, stars: r.on ? [...S.me.stars, { kind, id }] : S.me.stars.filter((s) => !(s.kind === kind && s.id === id)) };
    bump();
  }
}
export const starred = (kind, id) => use(() => S.me.stars.some((s) => s.kind === kind && s.id === id));
const order = (l) => {
  const stars = S.me.stars.filter((s) => s.kind === 'project').map((s) => s.id),
    rk = (p) => {
      const n = stars.indexOf(p.id);
      return n < 0 ? 999 : n;
    };
  return [...l].sort((a, b) => rk(a) - rk(b) || a.name.localeCompare(b.name));
};
const HERE = ['backlog', 'board', 'timeline', 'releases', 'reports'];
/** The side menu. Where there is little room it opens over the page, and closes when a page is chosen. */
function Side({ over, close }) {
  const r = use(() => S.route),
    list = use(() => order(projects())),
    cur = r.parts[0] === 'p' ? project(r.parts[1]) : r.q.item || r.parts[0] === 'i' ? project((r.parts[1] || '').split('-')[0]) : null,
    [shut, setShut] = useState({}),
    tab = r.parts[2] || cur?.tabs[0],
    { shown: pages, more } = use(myMenu),
    first = pages[0]?.[0] === '/plans'; // plans stand on top, until someone moves them
  const shown = list.slice(0, 9);
  if (cur && !cur.archivedAt && !shown.some((p) => p.id === cur.id)) shown[8] = cur;
  const waiting = use(() => {
    if (!cur) return null;
    let n = 0;
    for (const i of S.items.values())
      if (
        i.projectId === cur.id &&
        !i.archivedAt &&
        !i.sprintId &&
        S.idx.types.get(i.typeId)?.level === 0 &&
        st(i.statusId)?.cat !== 'done'
      )
        n++;
    return n;
  });
  useEffect(() => {
    if (!over) return undefined;
    const key = (e) => e.key === 'Escape' && !document.querySelector('.pop') && close();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [over]);
  return (
    <aside class={cx('side', over && 'over')} aria-label={t('Side menu')} onClick={(e) => over && e.target.closest('a') && close()}>
      {over && (
        <div class="sidetop">
          <Logo />
          <span class="sp" />
          <Ib n="x" label={t('Close')} onClick={close} />
        </div>
      )}
      <nav aria-label={t('Main')}>
        <Nav to="/" icon="circle-user-round" on={r.path === '/'}>
          {t('For you')}
        </Nav>
        <Fly
          icon="clock"
          label={t('Recent')}
          empty={t('What you open shows here.')}
          load={() =>
            api.get('/home').then((h) => ({
              items: h.viewed.slice(0, 12),
              projects: h.projects
                .map((i) => S.projects.get(i))
                .filter(Boolean)
                .slice(0, 3),
            }))
          }
        />
        <Fly
          icon="star"
          label={t('Starred')}
          empty={t('Star a project or an item and it shows here.')}
          load={() =>
            api.get('/home').then((h) => ({
              items: h.starred,
              projects: S.me.stars
                .filter((s) => s.kind === 'project')
                .map((s) => S.projects.get(s.id))
                .filter(Boolean),
            }))
          }
        />
        {first && (
          <Nav to="/plans" icon="chart-gantt" on={isAt('/plans', r.path)}>
            {t('Plans')}
          </Nav>
        )}
        <div class="grp">
          <a href="#/projects">{t('Projects')}</a>
          <span class="sp" />
          {S.me.role !== 'guest' && (
            <Ib
              n="plus"
              s={16}
              label={t('New project')}
              onClick={() => {
                close?.();
                go('/new');
              }}
            />
          )}
        </div>
        {shown.map((p) => {
          const here = p.id === cur?.id,
            open = here && !shut[p.id];
          return (
            <div key={p.id} class={cx('proj', here && 'here')}>
              <div class={cx('r', here && !HERE.includes(tab) && 'on')}>
                <a href={`#/p/${p.key}`} class="pl">
                  <Square p={p} />
                  <span class="cut">{p.name}</span>
                </a>
                <Menu
                  button={(x) => <Ib n="ellipsis" s={16} class="onhover" label={t('More actions')} {...x} />}
                  items={() => projMenu(p)}
                />
                {here && (
                  <Ib
                    n={open ? 'chevron-down' : 'chevron-right'}
                    s={15}
                    label={open ? t('Fold') : t('Unfold')}
                    onClick={() => setShut({ ...shut, [p.id]: open })}
                  />
                )}
              </div>
              {open &&
                HERE.filter((x) => p.tabs.includes(x)).map((x) => (
                  <Nav
                    key={x}
                    inn
                    to={`/p/${p.key}/${x}`}
                    on={tab === x}
                    end={x === 'backlog' && waiting ? <small>{num(waiting)}</small> : null}
                  >
                    {t(TABS[x][0])}
                  </Nav>
                ))}
            </div>
          );
        })}
        {list.length > shown.length && (
          <Nav to="/projects" icon="layout-grid">
            {t('All projects')}
          </Nav>
        )}
        {!list.length && <p class="mut pad">{t('No projects yet.')}</p>}
        <div class="grp">{t('Company')}</div>
        {pages.slice(first ? 1 : 0).map(([to, l, ic]) => (
          <Nav key={to} to={to} icon={ic} on={lit(to, r.path, pages)}>
            {t(l)}
          </Nav>
        ))}
        <Menu
          side="right"
          button={(p) => (
            <button type="button" class="r" {...p}>
              <Icon n="ellipsis" s={17} />
              <span class="cut">{t('More')}</span>
            </button>
          )}
          items={moreItems(more)}
        />
      </nav>
    </aside>
  );
}
function Rail() {
  const r = use(() => S.route),
    list = use(() => order(projects())),
    cur = r.parts[0] === 'p' ? project(r.parts[1]) : r.parts[0] === 'i' ? project((r.parts[1] || '').split('-')[0]) : null;
  const shown = list.slice(0, 7);
  if (cur && !cur.archivedAt && !shown.some((p) => p.id === cur.id)) shown[6] = cur;
  return (
    <aside class="rail" aria-label={t('Projects')}>
      {shown.map((p) => (
        <a key={p.id} href={`#/p/${p.key}`} class={cx(p.id === cur?.id && 'on')} aria-current={p.id === cur?.id ? 'page' : undefined}>
          <Square p={p} s={38} />
          <span class="cut">{p.name}</span>
        </a>
      ))}
      {list.length > shown.length && (
        <a href="#/projects">
          <span class="sq more">
            <Icon n="layout-grid" s={18} />
          </span>
          <span class="cut">{t('All')}</span>
        </a>
      )}
      {S.me.role !== 'guest' && (
        <a href="#/new" class="add" aria-label={t('New project')} data-tip={t('New project')}>
          <Icon n="plus" s={20} />
        </a>
      )}
    </aside>
  );
}
const Across = () => {
  const r = use(() => S.route),
    { shown, more } = use(myMenu);
  return (
    <nav class="across" aria-label={t('Main')}>
      {[['/', T('For you'), 'circle-user-round'], ...shown].map(([to, l, ic]) => (
        <a key={to} href={`#${to}`} class={cx(lit(to, r.path, shown) && 'on')} aria-current={lit(to, r.path, shown) ? 'page' : undefined}>
          <Icon n={ic} s={17} />
          {t(l)}
        </a>
      ))}
      <Menu
        button={(p) => (
          <button type="button" class={cx(more.some(([to]) => isAt(to, r.path) && !lit('/teams', r.path, shown)) && 'on')} {...p}>
            <Icon n="ellipsis" s={17} />
            {t('More')}
          </button>
        )}
        items={moreItems(more)}
      />
    </nav>
  );
};
function Dock() {
  const r = use(() => S.route),
    un = use(() => S.me.unread),
    [last] = useLocal('lastProjectKey', '');
  const p = project(r.parts[0] === 'p' ? r.parts[1] : last) || projects()[0];
  const add = use(mayAdd),
    plans = opens('/plans');
  return (
    <nav class={cx('dock', !add && 'four')} aria-label={t('Main')}>
      <a href="#/" class={cx(r.path === '/' && 'on')}>
        <Icon n="circle-user-round" s={21} />
        {t('For you')}
      </a>
      <a href={p ? `#/p/${p.key}/board` : '#/projects'} class={cx(r.parts[0] === 'p' && 'on')}>
        <Icon n="columns-3" s={21} />
        {t('Board')}
      </a>
      {add && (
        <button type="button" class="plus" aria-label={t('Create')} onClick={() => create()}>
          <Icon n="plus" s={24} w={2.4} />
        </button>
      )}
      {plans ? (
        <a href="#/plans" class={cx(isAt('/plans', r.path) && 'on')}>
          <Icon n="chart-gantt" s={21} />
          {t('Plans')}
        </a>
      ) : (
        <a href="#/projects" class={cx(r.path === '/projects' && 'on')}>
          <Icon n="layout-grid" s={21} />
          {t('Projects')}
        </a>
      )}
      <a href="#/notifications" class={cx(r.path === '/notifications' && 'on')}>
        <span class="rel">
          <Icon n="bell" s={21} />
          {un > 0 && <b class="badge">{un > 99 ? '99+' : un}</b>}
        </span>
        {t('Inbox')}
      </a>
    </nav>
  );
}

export function Shell({ children }) {
  const lk = look(),
    phone = usePhone(),
    tight = useTight(),
    over = phone || (tight && lk === 'classic'),
    [open, setOpen] = useLocal('side', true),
    [drawer, setDrawer] = useState(false),
    route = use(() => S.route.path),
    main = useRef();
  const toggle = () => (over ? setDrawer(!drawer) : setOpen(!open));
  useShortcuts(toggle);
  useEffect(() => {
    setDrawer(false);
    main.current?.scrollTo(0, 0);
    const p = S.route.parts;
    if (p[0] === 'p' && project(p[1])) {
      try {
        localStorage.setItem('sprint.lastProjectKey', JSON.stringify(p[1]));
      } catch {
        /* private */
      }
    }
  }, [route]);
  return (
    <div class={cx('app', phone && 'phone', !open && 'noside')}>
      <a
        class="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        {t('Go to the page')}
      </a>
      <Top phone={phone} tight={tight} over={over} toggle={toggle} />
      {lk === 'digitell' && !phone && <Across />}
      <div class="body">
        {over
          ? drawer && (
              <>
                <div class="shade" onClick={() => setDrawer(false)} />
                <Side over close={() => setDrawer(false)} />
              </>
            )
          : open && (lk === 'digitell' ? <Rail /> : <Side />)}
        <main class="main" id="main" tabIndex={-1} ref={main}>
          {children}
        </main>
      </div>
      {phone && <Dock />}
    </div>
  );
}

// ---- keyboard: letters work when nothing is being written. The chosen item is the one under .cursor, or the open one.
export const cursor = { id: null };
/** Keys that open a list for the chosen item, with the button on the page that the list should sit under. */
const LIST = {
  a: ['assignee', '[data-key=assignee],.facebtn'],
  s: ['status', '.pill.act'],
  p: ['priority', '[data-key=priority],.pribtn'],
};
const chosen = () => {
  const q = S.route.q.item || (S.route.parts[0] === 'i' && S.route.parts[1]);
  return q ? itemByKey(q) : S.items.get(cursor.id);
};
export function setCursor(id, scroll = true) {
  cursor.id = id;
  document.querySelectorAll('[data-id].cursor').forEach((x) => x.classList.remove('cursor'));
  const el = id && document.querySelector(`.main [data-id="${id}"]`);
  if (el) {
    el.classList.add('cursor');
    if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
function useShortcuts(side) {
  const f = useRef();
  f.current = side;
  useEffect(() => {
    let lead = 0;
    const key = (e) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        palette();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const w = e.target.closest?.('input,textarea,select,[contenteditable=true]');
      if (w || document.querySelector('.pop')) return;
      const dlg = document.querySelector('.dialog'),
        inItem = dlg?.classList.contains('itemdlg');
      if (dlg && !inItem) return;
      const k = e.code?.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key;
      const p = project(S.route.parts[0] === 'p' ? S.route.parts[1] : ''),
        i = chosen();
      const did = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      const click = (sel) => {
        const el = document.querySelector(sel);
        if (el) {
          did();
          el.click();
        }
      };
      if (lead && Date.now() - lead < 1200) {
        lead = 0;
        const to = {
          h: '/',
          b: p && `/p/${p.key}/board`,
          l: p && `/p/${p.key}/backlog`,
          t: p && `/p/${p.key}/timeline`,
          r: p && `/p/${p.key}/reports`,
          s: '/search',
          p: '/plans',
          d: '/dashboards',
        }[k];
        if (to && opens(to)) {
          did();
          go(to);
        }
        return;
      }
      if (k === 'g') {
        lead = Date.now();
        return;
      }
      if (e.key === '?') {
        did();
        help();
        return;
      }
      if (e.key === '/') {
        const s = document.querySelector('.main [data-find]');
        did();
        if (s) s.focus();
        else palette();
        return;
      }
      if (e.key === '[') {
        did();
        f.current();
        return;
      }
      if (k === 'c' && !inItem) {
        if (!mayAdd()) return;
        did();
        create(p ? { projectId: p.can.create ? p.id : undefined } : {});
        return;
      }
      if ((k === 'j' || k === 'k') && !dlg) {
        const l = [...document.querySelectorAll('.main [data-id]')].filter((x) => x.offsetParent);
        if (!l.length) return;
        did();
        const n = l.findIndex((x) => Number(x.dataset.id) === cursor.id);
        setCursor(Number(l[n < 0 ? 0 : Math.max(0, Math.min(l.length - 1, n + (k === 'j' ? 1 : -1)))].dataset.id));
        return;
      }
      if (!i) return;
      const scope = inItem ? '.itemdlg' : S.route.parts[0] === 'i' ? '.itempage' : `.main [data-id="${i.id}"]`;
      if (e.key === 'Enter' && !dlg && document.activeElement?.closest('button,a') === null) {
        did();
        openItem(i.key);
      } else if (k === 'i' && can(i, 'assign')) {
        did();
        save(i, { assigneeId: S.me.id });
        toast(t('{key} is yours', { key: i.key }));
      } else if (LIST[k]) {
        did();
        const [kind, sel] = LIST[k];
        openList(
          kind,
          i,
          document.querySelector(
            sel
              .split(',')
              .map((y) => `${scope} ${y}`)
              .join(),
          ) || document.querySelector(scope),
        );
      } else if (
        k === 'x' &&
        !inItem &&
        S.projects.get(i.projectId)?.can.bulk &&
        document.querySelector('.main :is(.board,.backlog,.tablebox)')
      ) {
        did();
        pickItem(
          i.id,
          e,
          [...document.querySelectorAll('.main [data-id]')].map((x) => Number(x.dataset.id)),
        );
      } else if (k === 'm') {
        if (inItem || S.route.parts[0] === 'i') click('[data-key=comment]');
        else {
          did();
          setQ({ item: i.key, write: '1' }, false);
        }
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
}
