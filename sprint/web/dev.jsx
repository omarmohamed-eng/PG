// The code of a project: pull requests, deployments and branches, and how fast work goes from a person to the users.
import { useMemo, useState } from 'preact/hooks';
import { S, ago, cx, fmtDay, num, openItem, plural, t, today, use, useGet } from './lib.js';
import { Avatar, Bones, Empty, Icon, Oops, Pill, Seg } from './ui.jsx';
import { Head } from './settings.jsx';
import { Columns, Figure, Stat } from './charts.jsx';
import { useSpan } from './reports.jsx';
import { addDays, daysBetween } from '../shared/dates.js';

const PR = {
  open: ['git-pull-request', 'ok', 'Open'],
  draft: ['git-pull-request-draft', '', 'Draft'],
  merged: ['git-merge', 'purple', 'Merged'],
  closed: ['git-pull-request-closed', 'bad', 'Closed'],
};
const mid = (l) => {
  if (!l.length) return null;
  const s = [...l].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const hours = (a, b) => (Date.parse(b) - Date.parse(a)) / 36e5;
export const took = (h) =>
  h == null
    ? '–'
    : h < 1
      ? t('{n} min', { n: num(Math.round(h * 60)) })
      : h < 36
        ? t('{n} h', { n: num(Math.round(h * 10) / 10) })
        : plural(Math.round((h / 24) * 10) / 10, 'day', 'days');
/** The person here who uses this GitHub name, if somebody does. */
export const byGithub = (n) => n && [...S.users.values()].find((u) => u.github?.toLowerCase() === n.toLowerCase());
export const Who = ({ n, size = 24 }) => {
  const u = use(() => byGithub(n));
  return u ? (
    <Avatar id={u.id} size={size} />
  ) : (
    <span class="gh_" data-tip={n || t('Unknown')}>
      {(n || '?').slice(0, 2)}
    </span>
  );
};
export const Items = ({ l, n = 2 }) => (
  <span class="prkeys">
    {l.slice(0, n).map((i) => (
      <a
        key={i.id}
        class="key"
        href={`#/i/${i.key}`}
        data-tip={i.summary}
        onClick={(e) => {
          e.preventDefault();
          openItem(i.key);
        }}
      >
        {i.key}
      </a>
    ))}
    {l.length > n && <small class="mut">+{num(l.length - n)}</small>}
  </span>
);
export const Checks = ({ c }) =>
  c === 'success' ? (
    <Pill tone="done" icon="circle-check">
      {t('Passed')}
    </Pill>
  ) : c === 'failed' ? (
    <Pill tone="bad" icon="circle-x">
      {t('Failed')}
    </Pill>
  ) : c === 'running' ? (
    <Pill tone="warn" icon="loader-circle">
      {t('Running')}
    </Pill>
  ) : null;
export function PrRow({ d, end }) {
  const x = d.data,
    s = PR[d.state] || PR.open,
    votes = Object.values(x.votes || {}),
    no = votes.includes('changes_requested'),
    old = d.state === 'open' ? hours(x.openedAt || d.at, new Date().toISOString()) : 0;
  return (
    <div class="prrow">
      <Icon n={s[0]} s={18} c={`pric ${s[1]}`} />
      <div class="grow">
        <a href={d.url} target="_blank" rel="noreferrer" class="prt" dir="auto">
          {d.title}
        </a>
        <small>
          {d.repo} #{d.ref}
          {x.into && (
            <>
              {' '}
              ·{' '}
              <span dir="ltr">
                {x.branch} → {x.into}
              </span>
            </>
          )}
          {x.add != null && (
            <>
              {' '}
              ·{' '}
              <span dir="ltr">
                <b class="add">+{num(x.add)}</b> <b class="del">−{num(x.del)}</b>
              </span>
            </>
          )}
        </small>
      </div>
      <Items l={d.items} />
      {no ? (
        <Pill tone="bad" icon="message-square-warning">
          {t('Changes asked')}
        </Pill>
      ) : x.approvals > 0 && d.state !== 'merged' ? (
        <Pill tone="done" icon="check">
          {plural(x.approvals, 'approval', 'approvals')}
        </Pill>
      ) : null}
      {d.state !== 'merged' && <Checks c={x.checks} />}
      {end || (
        <span
          class={cx('prage nowrap', old > 72 ? 'bad-ink' : 'mut')}
          data-tip={d.state === 'open' ? t('Open for {n}', { n: took(old) }) : undefined}
        >
          {d.state === 'merged' ? t('merged {when}', { when: ago(x.mergedAt || d.at) }) : ago(x.openedAt || d.at)}
        </span>
      )}
      <Who n={d.author} />
    </div>
  );
}
const week = (d) => {
  const back = (new Date(`${d}T00:00:00Z`).getUTCDay() - (S.settings.weekStart ?? 0) + 7) % 7;
  return addDays(d, -back);
};

export function Development({ p }) {
  const [d, err, again] = useGet(`/projects/${p.id}/dev`),
    [from, span] = useSpan('dev', 91),
    [at, set] = useState('open');
  const all = d || [],
    prs = all.filter((x) => x.kind === 'pr'),
    deps = all.filter((x) => x.kind === 'deploy'),
    prod = deps.filter((x) => x.data.env === 'production');
  const m = useMemo(() => {
    const mer = prs.filter((x) => x.state === 'merged' && (x.data.mergedAt || x.at).slice(0, 10) >= from),
      ok = prod.filter((x) => x.at.slice(0, 10) >= from),
      good = ok.filter((x) => ['success', 'old'].includes(x.state)).sort((a, b) => a.at.localeCompare(b.at)),
      lead = mer
        .map((x) => {
          const go = good.find((y) => y.at >= (x.data.mergedAt || x.at));
          return go && x.data.openedAt ? hours(x.data.openedAt, go.at) : null;
        })
        .filter((x) => x != null);
    const weeks = [];
    for (let w = week(from); w <= today(); w = addDays(w, 7)) weeks.push(w);
    const in_ = (l, w, f) => l.filter((x) => week(f(x).slice(0, 10)) === w).length;
    return {
      mer,
      ok,
      n: weeks.length,
      review: mid(
        mer.filter((x) => x.data.firstReviewAt && x.data.openedAt).map((x) => Math.max(0, hours(x.data.openedAt, x.data.firstReviewAt))),
      ),
      merge: mid(mer.filter((x) => x.data.openedAt).map((x) => hours(x.data.openedAt, x.data.mergedAt || x.at))),
      lead: mid(lead),
      bad: ok.filter((x) => x.state === 'failed').length,
      rows: weeks.map((w) => ({ label: fmtDay(w), key: w, vs: [in_(mer, w, (x) => x.data.mergedAt || x.at), in_(ok, w, (x) => x.at)] })),
    };
  }, [d, from]);
  if (err) return <Oops e={err} again={again} />;
  if (!d)
    return (
      <div class="mt">
        <Bones n={8} h={34} />
      </div>
    );
  if (!all.length) return <Connect p={p} />;
  const l = at === 'open' ? prs.filter((x) => ['open', 'draft'].includes(x.state)) : prs.filter((x) => x.state === at),
    envs = [...new Set(deps.map((x) => x.data.env || t('Other')))],
    loose = all.filter((x) => x.kind === 'branch' && x.state === 'open' && !prs.some((y) => y.data.branch === x.ref)),
    red = all.filter((x) => x.kind === 'build' && x.state === 'failed').slice(0, 5);
  const series = [
    { name: t('Merged pull requests'), color: 'var(--c1)' },
    { name: t('Deployments to production'), color: 'var(--c3)' },
  ];
  return (
    <div class="mt devpage">
      <Head title={t('Development')} about={t('Read from GitHub: every branch, commit or pull request that names an item.')}>
        {span}
      </Head>
      <section class="panel">
        <div class="stats">
          <Stat label={t('To the first review')} value={took(m.review)} note={t('half take less')} />
          <Stat label={t('From opening to merging')} value={took(m.merge)} note={t('half take less')} />
          <Stat label={t('From opening to the users')} value={took(m.lead)} note={t('half take less')} />
          <Stat label={t('Deployments a week')} value={num(Math.round((m.ok.length / Math.max(1, m.n)) * 10) / 10)} />
          <Stat
            label={t('Failed deployments')}
            value={m.ok.length ? `${num(Math.round((m.bad / m.ok.length) * 100))}%` : '–'}
            note={m.ok.length ? t('{n} of {all}', { n: num(m.bad), all: num(m.ok.length) }) : undefined}
            tone={m.bad / (m.ok.length || 1) > 0.15 ? 'bad-ink' : undefined}
          />
        </div>
      </section>
      <section class="panel">
        <header>
          <h3>{t('Pull requests')}</h3>
          <Seg
            value={at}
            onChange={set}
            label={t('Which pull requests')}
            options={[
              ['open', t('Open')],
              ['merged', t('Merged')],
              ['closed', t('Closed')],
            ].map(([id, label]) => ({
              id,
              label: (
                <>
                  {label}
                  <span class="segn">
                    {num(
                      id === 'open'
                        ? prs.filter((x) => ['open', 'draft'].includes(x.state)).length
                        : prs.filter((x) => x.state === id).length,
                    )}
                  </span>
                </>
              ),
            }))}
          />
        </header>
        {l.length ? (
          <div class="prs">
            {l.slice(0, 25).map((x) => (
              <PrRow key={x.id} d={x} />
            ))}
          </div>
        ) : (
          <Empty small icon="git-pull-request" title={t('None here')} />
        )}
      </section>
      <div class="roomcols">
        <section class="panel">
          <Figure
            title={t('Merged and deployed, week by week')}
            series={series}
            table={{ head: [t('Week of'), ...series.map((s) => s.name)], rows: m.rows.map((r) => [r.label, ...r.vs.map((v) => num(v))]) }}
          >
            <Columns rows={m.rows} series={series} h={230} label={t('Merged and deployed, week by week')} />
          </Figure>
        </section>
        <div class="stackwide">
          {envs.map((e) => {
            const x = deps.filter((y) => (y.data.env || t('Other')) === e);
            return (
              <section class="panel" key={e}>
                <header>
                  <h3>
                    {{ production: t('Production'), staging: t('Staging'), development: t('Development'), testing: t('Testing') }[e] || e}
                  </h3>
                  <span class="sp" />
                  <span class="mut">{t('last one {when}', { when: ago(x[0].at) })}</span>
                </header>
                <div class="deploys">
                  {x.slice(0, 5).map((y) => (
                    <div key={y.id}>
                      <Icon
                        n={y.state === 'failed' ? 'circle-x' : y.state === 'running' ? 'loader-circle' : 'circle-check'}
                        s={17}
                        c={y.state === 'failed' ? 'bad-ink' : 'okink'}
                      />
                      <span class="nowrap">{fmtDay(y.at.slice(0, 10))}</span>
                      <span class="grow">
                        <Items l={y.items} n={3} />
                      </span>
                      <Who n={y.author} size={22} />
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {red.length > 0 && (
            <section class="panel">
              <h3>{t('Failed builds')}</h3>
              <div class="deploys">
                {red.map((y) => (
                  <div key={y.id}>
                    <Icon n="circle-x" s={17} c="bad-ink" />
                    <a href={y.url} target="_blank" rel="noreferrer" class="grow cut">
                      {y.title}
                    </a>
                    <Items l={y.items} />
                    <span class="mut nowrap">{ago(y.at)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {loose.length > 0 && (
            <section class="panel">
              <h3>{t('Branches without a pull request')}</h3>
              <div class="deploys">
                {loose.slice(0, 6).map((y) => (
                  <div key={y.id}>
                    <Icon n="git-branch" s={17} />
                    <a href={y.url} target="_blank" rel="noreferrer" class="grow cut mono" dir="ltr">
                      {y.ref}
                    </a>
                    <Items l={y.items} n={1} />
                    <span class={cx('nowrap', daysBetween(y.at.slice(0, 10), today()) > 7 ? 'bad-ink' : 'mut')}>{ago(y.at)}</span>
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
const Connect = ({ p }) => (
  <div class="mt">
    <Empty
      icon="git-pull-request"
      title={t('See the code next to the work')}
      text={t(
        'Connect a GitHub repository, then write the key of an item, such as {key}, in a branch name, a commit or a pull request. It shows up here and inside the item.',
        { key: `${p.key}-1` },
      )}
    >
      {S.admin ? (
        <a class="btn hot" href="#/admin/repos">
          {t('Connect a repository')}
        </a>
      ) : (
        <p class="mut">{t('An admin can connect it from the admin pages.')}</p>
      )}
    </Empty>
  </div>
);
