// Where the page starts: who is here, and which page the address asks for.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './css/base.css';
import './css/app.css';
import './css/board.css';
import './css/item.css';
import './css/pages.css';
import './css/charts.css';
import './css/gantt.css';
import './css/manage.css';
import './css/settings.css';
import './css/forms.css';
import './css/more.css';
import './css/tests.css';
import { L, S, applyBoot, api, firstPage, go, live, loadTexts, t, use, useTitle } from './lib.js';
import { Asks, Bones, Empty, Oops, Tips, Toasts } from './ui.jsx';
import { lazy } from './lazy.jsx';
import { Shell } from './shell.jsx';
import { Project } from './project.jsx';
import { ItemDialog, ItemPage } from './item.jsx';
import { Notes } from './panels.jsx';
import { Home } from './home.jsx';

const page = (file, name) =>
  lazy(
    file,
    name,
    <div class="page">
      <Bones n={7} h={26} />
    </div>,
  );
const Login = lazy(() => import('./login.jsx'), 'Login', null),
  Join = lazy(() => import('./login.jsx'), 'Join', null),
  PublicForm = lazy(() => import('./public.jsx'), 'PublicForm', null),
  ClientPage = lazy(() => import('./public.jsx'), 'ClientPage', null);
const Search = page(() => import('./search.jsx'), 'Search'),
  Filters = page(() => import('./search.jsx'), 'Filters'),
  Projects = page(() => import('./projects.jsx'), 'Projects'),
  NewProject = page(() => import('./projects.jsx'), 'NewProject'),
  Reviews = page(() => import('./reviews.jsx'), 'Reviews'),
  Plans = page(() => import('./plans.jsx'), 'Plans'),
  Dashboards = page(() => import('./dashboards.jsx'), 'Dashboards'),
  Goals = page(() => import('./goals.jsx'), 'Goals'),
  Teams = page(() => import('./teams.jsx'), 'Teams'),
  People = page(() => import('./teams.jsx'), 'People'),
  Me = page(() => import('./me.jsx'), 'Me'),
  Admin = page(() => import('./admin.jsx'), 'Admin'),
  RulesAll = page(() => import('./rules.jsx'), 'RulesAll'),
  TimePage = page(() => import('./reports.jsx'), 'TimePage');

function Page() {
  const r = use(() => S.route),
    [a, b, c] = r.parts;
  useTitle(
    {
      undefined: t('For you'),
      search: t('Search'),
      filters: t('Filters'),
      projects: t('Projects'),
      new: t('New project'),
      reviews: t('Reviews'),
      plans: t('Plans'),
      dashboards: t('Dashboards'),
      goals: t('Goals'),
      teams: t('Teams'),
      people: t('People'),
      me: t('Profile'),
      admin: t('Admin'),
      rules: t('Rules'),
      time: t('Timesheet'),
      notifications: t('Notifications'),
    }[a],
  );
  switch (a) {
    case undefined:
      return <Home />;
    case 'p':
      return <Project key={b} k={b} tab={c} />;
    case 'i':
      return <ItemPage k={b} />;
    case 'search':
      return <Search />;
    case 'filters':
      return <Filters />;
    case 'projects':
      return <Projects />;
    case 'new':
      return <NewProject />;
    case 'reviews':
      return <Reviews />;
    case 'plans':
      return <Plans id={b} tab={c} />;
    case 'dashboards':
      return <Dashboards id={b} />;
    case 'goals':
      return <Goals id={b} />;
    case 'teams':
      return <Teams id={b} />;
    case 'people':
      return <People id={b} />;
    case 'me':
      return <Me tab={b} />;
    case 'admin':
      return <Admin tab={b} />;
    case 'rules':
      return <RulesAll id={b} />;
    case 'time':
      return <TimePage />;
    case 'notifications':
      return <Notes page />;
    default:
      return (
        <div class="page">
          <Empty icon="compass" title={t('This page does not exist')}>
            <a class="btn" href="#/">
              {t('Go to the start')}
            </a>
          </Empty>
        </div>
      );
  }
}
function App() {
  const [st, set] = useState('load'),
    [err, setErr] = useState(null),
    item = use(() => S.route.q.item),
    first = use(() => S.route.parts[0]);
  const start = async () => {
    set('load');
    try {
      const b = await api.get('/boot');
      await loadTexts(b.me.lang || L.lang);
      applyBoot(b);
      if (!location.hash) go(firstPage(), true);
      live();
      set('in');
    } catch (e) {
      if (e.status === 401) set('out');
      else {
        setErr(e.code ? e : { code: 'offline' });
        set('err');
      }
    }
  };
  useEffect(() => {
    start();
  }, []);
  if (first === 'join') return <Join token={S.route.parts[1]} />;
  if (st === 'load')
    return (
      <div class="splash" aria-busy="true">
        <i />
      </div>
    );
  if (st === 'err')
    return (
      <div class="page">
        <Oops e={err} again={start} />
      </div>
    );
  if (st === 'out') return <Login onIn={start} />;
  return (
    <Shell>
      <Page />
      {item && <ItemDialog key={item} k={item} />}
    </Shell>
  );
}
const pub = /^\/([fs])\/([\w-]+)/.exec(location.pathname);
loadTexts()
  .catch(() => {
    L.lang = 'en';
  })
  .then(() =>
    render(
      <>
        {pub ? pub[1] === 'f' ? <PublicForm token={pub[2]} /> : <ClientPage token={pub[2]} /> : <App />}
        <Asks />
        <Toasts />
        <Tips />
      </>,
      document.getElementById('app'),
    ),
  );
