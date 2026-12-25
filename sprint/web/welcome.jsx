// The welcome of a project: shown to someone who opens it the first time, and read again from the Share menu of the project.
import { useRef, useState, useEffect } from 'preact/hooks';
import { S, T, api, attempt, cx, guest, t, toast, use, useGet, user, project } from './lib.js';
import { Avatar, Bar, Bones, Btn, Dialog, Ib, Icon, Oops, show } from './ui.jsx';
import { Square } from './bits.jsx';
import { Html } from './item.jsx';
import { TABS } from './panels.jsx';

/** Pages of the program, outside the project, that a first step can lead to. */
export const PLACES = {
  '#/me/notifications': [T('Their notifications'), 'bell', T('Notifications')],
  '#/me/look': [T('Look and language'), 'palette', T('Look and language')],
};
/** Where a step leads for this person. Null when it leads nowhere, or to a page this project does not show. */
export function wayOf(to, p) {
  if (!to) return null;
  const page = /^page:(\w+)$/.exec(to)?.[1];
  if (page === 'mine') {
    const jql = `project = ${p.key} AND assignee = currentUser() ORDER BY priority DESC`;
    return { href: `#/search?jql=${encodeURIComponent(jql)}`, icon: 'circle-user-round', label: t('Your items') };
  }
  if (page) return p.tabs.includes(page) ? { href: `#/p/${p.key}/${page}`, icon: TABS[page][1], label: t(TABS[page][0]) } : null;
  if (PLACES[to]) return { href: to, icon: PLACES[to][1], label: t(PLACES[to][2]) };
  if (to.startsWith('#/')) return { href: to, icon: 'arrow-right', label: t('Open@do') };
  if (/^[a-z][a-z0-9]*-\d+$/i.test(to)) return { href: `#/i/${to.toUpperCase()}`, icon: 'square-check-big', label: to.toUpperCase() };
  const url = to.includes('://') ? to : `https://${to}`;
  return URL.canParse(url) ? { href: url, icon: 'external-link', label: new URL(url).hostname.replace(/^www\./, ''), away: true } : null;
}

/** The welcome as people see it. onTick(step id, on) is called for a tick, and also when the link of a step is followed. */
function Sheet({ p, w, done, onTick, onClose, foot }) {
  const title = w.title || t('Welcome to {project}', { project: p.name }),
    lead = user(p.leadId),
    all = w.steps.length,
    n = w.steps.filter((s) => done.includes(s.id)).length,
    ask = lead?.active && lead.id !== S.me.id && t('Questions? Ask {name}, who leads the project.', { name: lead.name });
  return (
    <Dialog plain label={title} width={600} class="welcome" onClose={onClose} foot={foot}>
      <header>
        <Square p={p} s={44} />
        <h2 dir="auto">{title}</h2>
        <Ib n="x" label={t('Close')} onClick={onClose} />
      </header>
      <div class="in">
        {w.body && <Html html={w.body} />}
        {all > 0 && (
          <section aria-label={t('First steps')}>
            <h3>
              {t('First steps')}
              {n === all ? (
                <span class="ok-ink">
                  <Icon n="circle-check" s={16} />
                  {t('You are all set')}
                </span>
              ) : (
                <span>{t('{done} of {n} done', { done: n, n: all })}</span>
              )}
            </h3>
            <Bar done={n} n={all} h={4} />
            <ul>
              {w.steps.map((s) => {
                const on = done.includes(s.id),
                  way = wayOf(s.to, p);
                return (
                  <li key={s.id} class={cx(on && 'is-on')}>
                    <label>
                      <input type="checkbox" checked={on} onChange={(e) => onTick(s.id, e.currentTarget.checked)} />
                      <i>
                        <Icon n="check" s={13} w={3} />
                      </i>
                      <span dir="auto">{s.text}</span>
                    </label>
                    {way && (
                      <a
                        href={way.href}
                        {...(way.away ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        onClick={() => {
                          onTick(s.id, true);
                          if (!way.away) onClose();
                        }}
                      >
                        <Icon n={way.icon} s={15} />
                        <span class="cut">{way.label}</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {ask && (
          <p class="ask">
            <Avatar u={lead} size={26} tip={false} />
            {guest() ? (
              ask
            ) : (
              <a href={`#/people/${lead.id}`} onClick={onClose}>
                {ask}
              </a>
            )}
          </p>
        )}
      </div>
    </Dialog>
  );
}
const tickIn = (list, id, on) => (on ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id));

function Welcome({ id, first, onLeft, done: close }) {
  const p = use(() => S.projects.get(id)),
    away = use(() => S.route.parts[0] !== 'p' || project(S.route.parts[1])?.id !== id),
    [w, err, again] = useGet(`/welcome/${id}`),
    [mine, setMine] = useState(null),
    turn = useRef(0);
  useEffect(() => {
    if (away) close(); // it belongs to this project only
  }, [away]);
  if (!p) return null;
  if (!w?.steps)
    return (
      <Dialog title={t('Welcome to {project}', { project: p.name })} width={600} onClose={() => close()}>
        {err || w ? <Oops e={err || { code: 'not_found' }} again={again} /> : <Bones />}
      </Dialog>
    );
  const done = mine || w.done,
    left = w.steps.filter((s) => !done.includes(s.id)).length;
  const mark = async (b) => {
    const n = ++turn.current,
      r = await attempt(() => api.post(`/welcome/${id}`, b));
    if (r && n === turn.current) onLeft(r.welcome); // only the answer to the last of several quick ticks counts
    return r;
  };
  const tick = async (step, on) => {
    if (done.includes(step) === on) return;
    const put = (x) => setMine((l) => tickIn(l || w.done, step, x));
    put(on);
    if (!(await mark({ step, on }))) put(!on);
  };
  return (
    <Sheet
      p={p}
      w={w}
      done={done}
      onTick={tick}
      onClose={() => close()}
      foot={
        <>
          {left > 0 && (
            <button
              type="button"
              class="link"
              onClick={async () => {
                if (await mark({ hidden: true })) toast(t('Hidden. You can still read it from the Share menu.'));
                close();
              }}
            >
              {t('Do not show this again')}
            </button>
          )}
          <span class="sp" />
          <Btn kind="hot" onClick={() => close()}>
            {first ? t('Start@do') : t('Close')}
          </Btn>
        </>
      }
    />
  );
}
/** Opens the welcome of a project. onLeft hears what is left of the steps after every tick. */
export const openWelcome = (p, { first, onLeft }) => show((done) => <Welcome id={p.id} first={first} onLeft={onLeft} done={done} />);

/** What people will see, before it is saved. The ticks here are only for looking. */
function Try({ p, w, close }) {
  const [done, set] = useState([]);
  return (
    <Sheet
      p={p}
      w={w}
      done={done}
      onTick={(id, on) => set((l) => tickIn(l, id, on))}
      onClose={close}
      foot={
        <>
          <span class="mut">{t('Only you see this. Nothing is saved.')}</span>
          <span class="sp" />
          <Btn onClick={close}>{t('Close')}</Btn>
        </>
      }
    />
  );
}
export const tryWelcome = (p, w) => show((done) => <Try p={p} w={w} close={() => done()} />);
