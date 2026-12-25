// A project: its title, its tabs, and the page under them.
import { useEffect } from 'preact/hooks';
import { S, api, attempt, bump, cx, go, guest, plural, project, t, toast, uniq, use, useTight, useTitle, user, view } from './lib.js';
import { Btn, Dialog, Empty, Faces, Ib, Icon, Menu, Note, Switch, copy, show } from './ui.jsx';
import { Square } from './bits.jsx';
import { TABS } from './panels.jsx';
import { toggleStar } from './shell.jsx';
import { lazy } from './lazy.jsx';
import { Board } from './board.jsx';
import { Backlog } from './backlog.jsx';

const Summary = lazy(() => import('./summary.jsx'), 'Summary'),
  Timeline = lazy(() => import('./timeline.jsx'), 'Timeline'),
  Calendar = lazy(() => import('./calendar.jsx'), 'Calendar'),
  Reports = lazy(() => import('./reports.jsx'), 'Reports'),
  List = lazy(() => import('./search.jsx'), 'ProjectList'),
  Forms = lazy(() => import('./forms.jsx'), 'Forms'),
  Releases = lazy(() => import('./releases.jsx'), 'Releases'),
  Tests = lazy(() => import('./quality.jsx'), 'Tests'),
  Development = lazy(() => import('./dev.jsx'), 'Development'),
  Settings = lazy(() => import('./settings.jsx'), 'Settings'),
  Estimate = lazy(() => import('./estimate.jsx'), 'Estimate'),
  Rules = lazy(() => import('./rules.jsx'), 'Rules');
const PAGES = {
  summary: Summary,
  timeline: Timeline,
  backlog: Backlog,
  board: Board,
  calendar: Calendar,
  reports: Reports,
  list: List,
  forms: Forms,
  releases: Releases,
  tests: Tests,
  dev: Development,
  settings: Settings,
  rules: Rules,
  estimate: Estimate,
};
const FILL = ['board', 'timeline', 'calendar'];
/** A way to one of the project's other pages: with its name, or only its sign where there is little room. */
const Tool = ({ to, icon, label, small }) =>
  small ? (
    <Ib n={icon} label={label} onClick={() => go(to)} />
  ) : (
    <a class="btn" href={`#${to}`}>
      <Icon n={icon} s={16} />
      {label}
    </a>
  );
/** The projects opened since the page was loaded, with what is left of the welcome of each: { first, left, n }, or null. */
const visited = new Map();
const greet = async (p, first) =>
  (await import('./welcome.jsx')).openWelcome(p, {
    first,
    onLeft: (x) => {
      visited.set(p.id, x);
      bump();
    },
  });
export function Project({ k, tab }) {
  const p = use(() => project(k)),
    look = use(() => view().look),
    tight = useTight(),
    star = use(() => S.me.stars.some((s) => s.kind === 'project' && s.id === p?.id)),
    hello = use(() => visited.get(p?.id)),
    reading = use(() => S.route.q.item);
  const at = PAGES[tab] ? tab : p?.tabs.includes('board') && p.kind === 'scrum' ? 'board' : p?.tabs[0];
  useTitle(p && `${p.name} · ${t(TABS[at]?.[0] || { rules: 'Automation', estimate: 'Estimate together' }[at] || 'Settings')}`);
  useEffect(() => {
    if (!p || visited.has(p.id)) return;
    visited.set(p.id, null);
    api.post(`/visits/project/${p.id}`).then(
      (r) => {
        visited.set(p.id, r.welcome);
        bump();
      },
      () => {},
    );
  }, [p?.id]);
  useEffect(() => {
    if (!hello?.first || reading) return; // someone who came for one item reads that first
    visited.set(p.id, { ...hello, first: false });
    greet(p, true);
  }, [p?.id, hello, reading]);
  if (!p)
    return (
      <div class="page">
        <Empty icon="folder-search" title={t('There is no such project, or you cannot see it.')}>
          <a class="btn" href="#/projects">
            {t('All projects')}
          </a>
        </Empty>
      </div>
    );
  const Body = PAGES[at],
    faces = uniq(
      [
        p.leadId,
        ...p.members.map((m) => m.userId),
        ...[...S.items.values()].filter((i) => i.projectId === p.id).map((i) => i.assigneeId),
      ].filter((u) => u && S.users.get(u)?.active),
    ).slice(0, 12);
  return (
    <div class={cx('page project', FILL.includes(at) && 'fill')}>
      <header class="projhead">
        <nav class="bc" aria-label={t('Where you are')}>
          <a href="#/projects">{t('Projects')}</a>
          <Icon n="chevron-right" s={13} />
          {p.sandboxOf ? t('Sandbox') : p.kind === 'scrum' ? t('Scrum project') : t('Kanban project')}
        </nav>
        <div class="h">
          <Square p={p} s={look === 'digitell' ? 38 : 32} />
          <h1 class="cut">{p.name}</h1>
          <Ib
            n="star"
            s={17}
            on={star}
            class={star && 'gold'}
            label={star ? t('Remove from starred') : t('Add to starred')}
            onClick={() => toggleStar('project', p.id)}
          />
          {look === 'digitell' && !tight && <Faces ids={faces} max={6} />}
          <span class="sp" />
          {hello?.left > 0 &&
            (tight ? (
              <Ib n="footprints" class="calm" label={t('First steps')} badge={hello.left} onClick={() => greet(p)} />
            ) : (
              <button type="button" class="btn hello" onClick={() => greet(p)}>
                <Icon n="footprints" s={16} />
                {t('First steps')}
                <small>
                  <bdi dir="ltr">
                    {hello.n - hello.left}/{hello.n}
                  </bdi>
                </small>
              </button>
            ))}
          <Menu
            align="end"
            button={(b) => <Ib n="share-2" label={t('Share')} {...b} />}
            items={[
              {
                icon: 'link',
                label: t('Copy link'),
                onClick: () => copy(`${location.origin}/#/p/${p.key}/${at}`).then(() => toast(t('Link copied'))),
              },
              p.welcome && {
                icon: 'footprints',
                label: t('Welcome to the project'),
                about: t('What it is about, and the first steps'),
                onClick: () => greet(p),
              },
              p.can.manage && {
                icon: 'globe',
                label: t('Link for a client'),
                about: t('Progress only, no sign-in needed'),
                onClick: () => show((done) => <ClientLink id={p.id} done={done} />),
              },
              {
                icon: 'download',
                label: t('Export to Excel (CSV)'),
                onClick: () => {
                  location.href = `/api/export.csv?jql=${encodeURIComponent(`project = ${p.key} ORDER BY key`)}`;
                },
              },
              S.settings.live &&
                !guest() && {
                  icon: 'file-spreadsheet',
                  label: t('Live link for Google Sheets and Excel'),
                  onClick: async () => (await import('./live.jsx')).liveLink({ name: p.name, jql: `project = ${p.key} ORDER BY key` }),
                },
            ]}
          />
          {look === 'digitell' ? (
            <>
              {p.can.automate && <Tool to={`/p/${p.key}/rules`} icon="zap" label={t('Automation')} small={tight} />}
              {p.can.manage && <Tool to={`/p/${p.key}/settings`} icon="settings-2" label={t('Settings')} small={tight} />}
            </>
          ) : (
            <>
              {p.can.automate && (
                <Ib n="zap" label={t('Automation')} on={at === 'rules' || undefined} onClick={() => go(`/p/${p.key}/rules`)} />
              )}
              <Ib
                n="maximize-2"
                s={17}
                label={t('Full screen')}
                onClick={() => {
                  document.body.classList.toggle('focus');
                  if (document.body.classList.contains('focus')) toast(t('Press Escape to leave full screen'));
                }}
              />
            </>
          )}
        </div>
        <nav class="tabs" aria-label={t('Pages of this project')}>
          {p.tabs.map((x) => (
            <a key={x} href={`#/p/${p.key}/${x}`} class={cx(x === at && 'on')} aria-current={x === at ? 'page' : undefined}>
              {look !== 'digitell' && <Icon n={TABS[x][1]} s={15} />}
              {x === 'board' && p.kind === 'scrum' && look !== 'digitell' ? t('Active sprints') : t(TABS[x][0])}
            </a>
          ))}
        </nav>
      </header>
      {p.archivedAt && (
        <Note
          icon="archive"
          end={
            p.role === 'admin' && (
              <button
                type="button"
                class="link"
                onClick={() => attempt(() => api.post(`/projects/${p.id}/archive`, { on: false }), t('{name} is back', { name: p.name }))}
              >
                {t('Bring it back')}
              </button>
            )
          }
        >
          {t('This project is archived. You can read it but not change it.')}
        </Note>
      )}
      {p.sandboxOf && (
        <Note icon="flask-conical">{t('This is a sandbox: a copy to try things on. Nothing here changes the real project.')}</Note>
      )}
      {p.estimating && at !== 'estimate' && (
        <Note
          icon="square-stack"
          end={
            <a class="btn hot sm" href={`#/p/${p.key}/estimate`}>
              {p.can.edit ? t('Join') : t('Watch it')}
            </a>
          }
        >
          {p.estimating.leadId === S.me.id
            ? t('You are estimating {n} with the team', { n: plural(p.estimating.n, 'item', 'items') })
            : t('{name} is estimating {n} with the team', {
                name: user(p.estimating.leadId)?.name || t('Someone'),
                n: plural(p.estimating.n, 'item', 'items'),
              })}
        </Note>
      )}
      <Body p={p} />
    </div>
  );
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.querySelector('.dialog,.pop')) document.body.classList.remove('focus');
});
function ClientLink({ id, done }) {
  const p = use(() => S.projects.get(id)),
    url = p.shareToken && `${location.origin}/s/${p.shareToken}`;
  return (
    <Dialog
      title={t('Link for a client')}
      width={500}
      onClose={() => done()}
      foot={
        <Btn kind="hot" onClick={() => done()}>
          {t('Done@do')}
        </Btn>
      }
    >
      <p class="say">
        {t(
          'Anyone with the link sees the progress of this project: what is finished, what is being done, and the release dates. No names, comments, estimates or hidden items.',
        )}
      </p>
      <Switch
        on={!!p.shareToken}
        label={t('The link is on')}
        onChange={(on) => attempt(() => api.post(`/projects/${p.id}/share`, { on }))}
      />
      {url && (
        <div class="copyrow">
          <input class="inp" readOnly value={url} dir="ltr" onFocus={(e) => e.currentTarget.select()} />
          <Btn icon="copy" onClick={() => copy(url).then(() => toast(t('Link copied')))}>
            {t('Copy')}
          </Btn>
          <a class="btn" href={url} target="_blank" rel="noreferrer">
            {t('Open@do')}
          </a>
        </div>
      )}
    </Dialog>
  );
}
