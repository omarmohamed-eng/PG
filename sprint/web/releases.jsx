// Releases: what goes out, when, and whether it will be ready by then.
import { useMemo, useState } from 'preact/hooks';
import { S, api, attempt, cat, commas, cx, fmtDay, go, num, plural, t, toast, today, ty, use, useGet, useProjectItems } from './lib.js';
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
  Note,
  Pick,
  Pill,
  Row,
  Seg,
  confirm,
  copy,
  show,
  userOpt,
} from './ui.jsx';
import { people, save } from './bits.jsx';
import { Head, PickOther } from './settings.jsx';
import { MiniTable } from './table.jsx';
import { FindItem } from './find.jsx';
import { Stat } from './charts.jsx';
import { errText } from './errors.js';
import { addDays, daysBetween } from '../shared/dates.js';

const byDate = (a, b) => (a.date || '9').localeCompare(b.date || '9') || a.sort - b.sort;
export const inRelease = (items, id) => items.filter((i) => i.releases.includes(id) && ty(i.typeId)?.level === 0 && !i.archivedAt);
const count = (l) => ({ n: l.length, done: l.filter((i) => cat(i) === 'done').length, prog: l.filter((i) => cat(i) === 'prog').length });
/** When the open releases would be ready, one after the other, at the speed of the last four weeks. */
export function readiness(p, items) {
  const since = addDays(today(), -28),
    rate = items.filter((i) => ty(i.typeId)?.level === 0 && cat(i) === 'done' && i.resolvedAt?.slice(0, 10) > since).length / 28,
    out = new Map();
  let left = 0;
  for (const r of p.releases.filter((x) => x.status === 'open').sort(byDate)) {
    const c = count(inRelease(items, r.id));
    left += c.n - c.done;
    if (!c.n) continue;
    if (c.done === c.n) {
      out.set(r.id, { risk: 'ready' });
      continue;
    }
    if (!rate) continue;
    const ready = addDays(today(), Math.ceil(left / rate)),
      late = r.date ? daysBetween(r.date, ready) : null;
    out.set(r.id, { ready, late, risk: late == null ? null : late <= 0 ? 'ok' : late <= 7 ? 'watch' : 'late' });
  }
  return out;
}
const RISK = { ready: ['done', 'circle-check'], ok: ['done', 'circle-check'], watch: ['warn', 'eye'], late: ['bad', 'triangle-alert'] };
const Risk = ({ f }) =>
  f?.risk ? (
    <span
      data-tip={f.ready ? t('At the speed of the last four weeks it would be ready around {date}', { date: fmtDay(f.ready) }) : undefined}
    >
      <Pill tone={RISK[f.risk][0]} icon={RISK[f.risk][1]}>
        {{ ready: t('Ready to go'), ok: t('On its way'), watch: t('Tight'), late: t('Likely late') }[f.risk]}
      </Pill>
    </span>
  ) : null;
const When = ({ r }) => {
  if (r.status === 'released') return <span class="mut nowrap">{fmtDay((r.releasedAt || r.date || '').slice(0, 10))}</span>;
  if (!r.date) return <span class="mut">{t('No date')}</span>;
  const n = daysBetween(today(), r.date);
  return (
    <span class={cx('when2', n < 0 && 'bad-ink')}>
      <b>{fmtDay(r.date)}</b>
      <small>
        {n < 0 ? t('{n} late', { n: plural(-n, 'day', 'days') }) : n === 0 ? t('Today') : t('in {n}', { n: plural(n, 'day', 'days') })}
      </small>
    </span>
  );
};

export function Releases({ p }) {
  const id = Number(use(() => S.route.parts[3])),
    r = id && p.releases.find((x) => x.id === id),
    { items, ready } = useProjectItems(p.id);
  if (!ready)
    return (
      <div class="mt">
        <Bones n={7} h={40} />
      </div>
    );
  return r ? <One p={p} r={r} items={items} /> : <List p={p} items={items} />;
}

function List({ p, items }) {
  const [at, set] = useState('open'),
    by = (s) => p.releases.filter((r) => r.status === s),
    l = by(at).sort(at === 'open' ? byDate : (a, b) => byDate(b, a)),
    f = useMemo(() => readiness(p, items), [p, items]);
  return (
    <div class="mt rels">
      <Head title={t('Releases')} about={t('Group the items that go out together, and see early whether the date will hold.')}>
        {p.releases.length > 0 && (
          <Seg
            value={at}
            onChange={set}
            label={t('Which releases')}
            options={[
              ['open', t('Open')],
              ['released', t('Released')],
              ['archived', t('Archived')],
            ].map(([id, label]) => ({
              id,
              label: (
                <>
                  {label}
                  <span class="segn">{num(by(id).length)}</span>
                </>
              ),
            }))}
          />
        )}
        {p.can.release && (
          <Btn kind="hot" icon="plus" onClick={() => edit(p)}>
            {t('New release')}
          </Btn>
        )}
      </Head>
      {!p.releases.length ? (
        <Empty
          icon="package"
          title={t('No releases yet')}
          text={t('Give a release a name and a date, then add the items that must be in it.')}
        >
          {p.can.release && (
            <Btn kind="hot" icon="plus" onClick={() => edit(p)}>
              {t('New release')}
            </Btn>
          )}
        </Empty>
      ) : !l.length ? (
        <Empty
          small
          icon="package"
          title={{ open: t('No open release'), released: t('Nothing was released yet'), archived: t('The archive is empty') }[at]}
        />
      ) : (
        <div class="rlist">
          {l.map((r) => {
            const c = count(inRelease(items, r.id));
            return (
              <div key={r.id} class="rrow rel">
                <span class={cx('tile', r.status === 'released' ? 'ok' : r.status === 'archived' ? 'gray' : '')}>
                  <Icon n={r.status === 'released' ? 'package-check' : 'package'} s={18} />
                </span>
                <a class="rmain" href={`#/p/${p.key}/releases/${r.id}`}>
                  <b dir="auto">{r.name}</b>
                  {r.description && (
                    <small class="mut cut" dir="auto">
                      {r.description}
                    </small>
                  )}
                </a>
                <span class="relrisk">
                  <Risk f={f.get(r.id)} />
                </span>
                <div class="relbar">
                  <Bar done={c.done} prog={c.prog} n={c.n} h={8} />
                  <small class="mut">{c.n ? t('{done} of {n} done', { done: num(c.done), n: num(c.n) }) : t('No items yet')}</small>
                </div>
                <When r={r} />
                <Avatar id={r.ownerId} size={26} />
                {p.can.release && r.status === 'open' ? (
                  <Btn small onClick={() => releaseIt(p, r, items)}>
                    {t('Release@do')}
                  </Btn>
                ) : (
                  <span class="relgap" />
                )}
                <Menu
                  align="end"
                  button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: r.name })} {...b} />}
                  items={actions(p, r, items)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
const actions = (p, r, items) =>
  [
    { icon: 'file-text', label: t('Release notes'), onClick: () => notes(p, r, items) },
    { icon: 'chart-column', label: t('Report'), onClick: () => go(`/p/${p.key}/reports/release?release=${r.id}`) },
    {
      icon: 'search',
      label: t('Open in search'),
      onClick: () => go(`/search?jql=${encodeURIComponent(`project = ${p.key} AND release = "${r.name}" ORDER BY rank`)}`),
    },
    ...(p.can.release
      ? [
          '-',
          { icon: 'pencil', label: t('Edit'), onClick: () => edit(p, r) },
          r.status === 'released' && {
            icon: 'undo-2',
            label: t('Undo the release'),
            onClick: () =>
              attempt(
                () => api.post(`/projects/${p.id}/releases/${r.id}/release`, { undo: true }),
                t('{name} is open again', { name: r.name }),
              ),
          },
          p.releases.length > 1 && { icon: 'merge', label: t('Merge into another release'), onClick: () => away(p, r, items, true) },
          {
            icon: r.status === 'archived' ? 'archive-restore' : 'archive',
            label: r.status === 'archived' ? t('Bring it back') : t('Archive'),
            onClick: () =>
              attempt(() => api.patch(`/projects/${p.id}/releases/${r.id}`, { status: r.status === 'archived' ? 'open' : 'archived' })),
          },
          { icon: 'trash-2', label: t('Delete'), bad: true, onClick: () => away(p, r, items) },
        ]
      : []),
  ].filter(Boolean);

async function away(p, r, items, merge) {
  const n = inRelease(items, r.id).length,
    others = p.releases
      .filter((x) => x.id !== r.id && x.status !== 'archived')
      .map((x) => ({ id: x.id, label: x.name, hint: x.date ? fmtDay(x.date) : '' }));
  let to = 0;
  if (merge) {
    to = await show((done) => (
      <PickOther
        title={t('Merge {name} into another release', { name: r.name })}
        text={t('Its items move there, and {name} is removed.', { name: r.name })}
        options={others}
        yes={t('Merge')}
        bad={false}
        done={done}
      />
    ));
    if (!to) return;
  } else if (n && others.length) {
    to = await show((done) => (
      <PickOther
        title={t('Delete {name}?', { name: r.name })}
        text={t('{n} are in it. Choose the release they move to, or none.', { n: plural(n, 'item', 'items') })}
        options={[...others, { id: 0, label: t('No release') }]}
        done={done}
      />
    ));
    if (to === null) return;
  } else if (
    !(await confirm(
      t('Delete {name}?', { name: r.name }),
      n ? t('Its items stay, without a release.') : t('It has no items.'),
      t('Delete'),
      { bad: true },
    ))
  )
    return;
  if (
    await attempt(
      () => api.del(`/projects/${p.id}/releases/${r.id}${to ? `?to=${to}` : ''}`),
      merge ? t('Merged') : t('{name} was deleted', { name: r.name }),
    )
  )
    go(`/p/${p.key}/releases`);
}

export const edit = (p, r) => show((done) => <Form p={p} r={r} done={done} />);
function Form({ p, r, done }) {
  const [v, set] = useState(r ? { ...r } : { name: '', description: '', start: today(), date: null, ownerId: S.me.id }),
    [err, setErr] = useState(null),
    put = (k) => (x) => {
      set((o) => ({ ...o, [k]: x }));
      setErr(null);
    },
    wrong = v.start && v.date && v.start > v.date;
  const send = async () => {
    try {
      const { id } = await (r ? api.patch(`/projects/${p.id}/releases/${r.id}`, v) : api.post(`/projects/${p.id}/releases`, v));
      toast(r ? t('Saved') : t('{name} was created', { name: v.name }));
      done(id);
      if (!r) go(`/p/${p.key}/releases/${id}`);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Dialog
      title={r ? t('Edit release') : t('New release')}
      width={520}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim() || wrong} onClick={send}>
            {r ? t('Save') : t('Create')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} need err={err && errText(err, t)}>
        <Input value={v.name} onInput={put('name')} maxLength={60} autofocus placeholder={t('For example 2.4')} dir="auto" />
      </Row>
      <Row label={t('What is in it, in one line')}>
        <Input value={v.description} onInput={put('description')} dir="auto" />
      </Row>
      <div class="two">
        <Row label={t('Start')}>
          <DatePick value={v.start} onChange={put('start')} />
        </Row>
        <Row label={t('Release date')} err={wrong && t('This is before the start.')}>
          <DatePick value={v.date} onChange={put('date')} />
        </Row>
      </div>
      <Row label={t('Who looks after it')}>
        <Pick
          search
          clear
          value={v.ownerId}
          options={people(p.id).map((u) => userOpt(u.id))}
          onChange={put('ownerId')}
          placeholder={t('Nobody')}
        />
      </Row>
    </Dialog>
  );
}

export const releaseIt = (p, r, items) => show((done) => <Go p={p} r={r} items={items} done={done} />);
function Go({ p, r, items, done }) {
  const l = inRelease(items, r.id),
    open = l.filter((i) => cat(i) !== 'done'),
    next = p.releases.filter((x) => x.status === 'open' && x.id !== r.id).sort(byDate),
    [to, set] = useState(next[0]?.id ?? 0),
    [busy, setBusy] = useState(false);
  const flags = open.filter((i) => i.flagged || i.blockedBy.length),
    prs = l.filter((i) => cat(i) === 'done' && ['open', 'draft'].includes(i.pr?.state)),
    bad = l.filter((i) => i.tests?.fail),
    unrun = l.filter((i) => i.tests && !i.tests.fail && i.tests.pass < i.tests.n);
  const send = async () => {
    setBusy(true);
    const x = await attempt(() => api.post(`/projects/${p.id}/releases/${r.id}/release`, { to: open.length ? to || null : null }));
    setBusy(false);
    if (x) {
      done(true);
      toast(t('{name} is released', { name: r.name }), { link: { href: `#/p/${p.key}/releases/${r.id}`, label: t('Release notes') } });
    }
  };
  return (
    <Dialog
      title={t('Release {name}', { name: r.name })}
      width={500}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} onClick={send}>
            {t('Release@do')}
          </Btn>
        </>
      }
    >
      <p class="say">
        {open.length
          ? t('{done} are finished and {open} are not.', {
              done: plural(l.length - open.length, 'item', 'items'),
              open: plural(open.length, 'item', 'items'),
            })
          : l.length
            ? t('All {n} are finished.', { n: plural(l.length, 'item', 'items') })
            : t('There are no items in it.')}
      </p>
      {prs.length > 0 && (
        <Note tone="warn">
          {t('{n} finished, but the code is not merged yet: {list}', {
            n: plural(prs.length, 'item is', 'items are'),
            list: commas(prs.map((i) => i.key)),
          })}
        </Note>
      )}
      {flags.length > 0 && <Note tone="warn">{t('Stuck: {list}', { list: commas(flags.map((i) => i.key)) })}</Note>}
      {bad.length > 0 && <Note tone="warn">{t('A test failed for {list}', { list: commas(bad.map((i) => i.key)) })}</Note>}
      {unrun.length > 0 && (
        <Note tone="warn">{t('Tests are still waiting for a result: {list}', { list: commas(unrun.map((i) => i.key)) })}</Note>
      )}
      {open.length > 0 && (
        <Row label={t('What happens to the unfinished items')}>
          <Pick
            value={to}
            onChange={set}
            options={[
              ...next.map((x) => ({ id: x.id, label: t('Move to {name}', { name: x.name }), hint: x.date ? fmtDay(x.date) : '' })),
              { id: 0, label: t('Leave them in {name}', { name: r.name }) },
            ]}
          />
        </Row>
      )}
      <p class="mut">{t('Everyone who follows one of its items gets a message.')}</p>
    </Dialog>
  );
}

function One({ p, r, items }) {
  const l = inRelease(items, r.id),
    c = count(l),
    [at, set] = useState('all'),
    f = readiness(p, items).get(r.id),
    [dev] = useGet(`/projects/${p.id}/dev`),
    shown = at === 'all' ? l : l.filter((i) => cat(i) === at),
    put = (row) => attempt(() => api.patch(`/projects/${p.id}/releases/${r.id}`, row)),
    off = !p.can.release;
  const has = (i) => ({ releases: [...new Set([...i.releases, r.id])] });
  return (
    <div class="mt">
      <div class="rbhead tight">
        <Ib n="arrow-left" label={t('All releases')} onClick={() => go(`/p/${p.key}/releases`)} />
        <h2 dir="auto">{r.name}</h2>
        {r.status === 'released' ? (
          <Pill tone="done" icon="package-check">
            {t('Released {date}', { date: fmtDay((r.releasedAt || r.date || '').slice(0, 10)) })}
          </Pill>
        ) : r.status === 'archived' ? (
          <Pill icon="archive">{t('Archived')}</Pill>
        ) : (
          <Risk f={f} />
        )}
        <span class="sp" />
        <Btn icon="file-text" onClick={() => notes(p, r, items)}>
          {t('Release notes')}
        </Btn>
        {p.can.release && r.status === 'open' && (
          <Btn kind="hot" icon="package-check" onClick={() => releaseIt(p, r, items)}>
            {t('Release@do')}
          </Btn>
        )}
        <Menu align="end" button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />} items={actions(p, r, items)} />
      </div>
      <div class="relcols">
        <div class="stackwide">
          <section class="panel relhero">
            <div class="stats">
              <Stat
                label={t('Finished')}
                value={
                  <>
                    {num(c.done)} <small class="of">{t('of {n}', { n: num(c.n) })}</small>
                  </>
                }
              />
              <Stat label={t('In progress')} value={num(c.prog)} />
              <Stat label={t('Not started')} value={num(c.n - c.done - c.prog)} />
              {r.status === 'open' && r.date && (
                <Stat
                  label={daysBetween(today(), r.date) < 0 ? t('Days late') : t('Days left')}
                  value={num(Math.abs(daysBetween(today(), r.date)))}
                  tone={daysBetween(today(), r.date) < 0 ? 'bad-ink' : undefined}
                />
              )}
            </div>
            <Bar done={c.done} prog={c.prog} n={c.n} h={10} />
            {f?.ready && (
              <p class="mut">
                {f.late > 0
                  ? t('At the speed of the last four weeks it would be ready around {date}, {n} after the date.', {
                      date: fmtDay(f.ready),
                      n: plural(f.late, 'day', 'days'),
                    })
                  : t('At the speed of the last four weeks it would be ready around {date}.', { date: fmtDay(f.ready) })}
              </p>
            )}
          </section>
          <section class="panel">
            <header>
              <h3>{t('Items')}</h3>
              <Seg
                value={at}
                onChange={set}
                label={t('Which items')}
                options={[
                  ['all', t('All'), c.n],
                  ['todo', t('To do'), c.n - c.done - c.prog],
                  ['prog', t('In progress'), c.prog],
                  ['done', t('Done'), c.done],
                ].map(([id, label, n]) => ({
                  id,
                  label: (
                    <>
                      {label}
                      <span class="segn">{num(n)}</span>
                    </>
                  ),
                }))}
              />
              <span class="sp" />
              {p.can.edit && r.status !== 'archived' && (
                <FindItem
                  many
                  button={(b) => (
                    <Btn small icon="plus" {...b}>
                      {t('Add items')}
                    </Btn>
                  )}
                  skip={l.map((i) => i.id)}
                  only={(i) => i.projectId === p.id && ty(i.typeId)?.level === 0}
                  onPick={(i) => save(i, has(i))}
                />
              )}
            </header>
            {shown.length ? (
              <MiniTable
                items={[...shown].sort(
                  (a, b) => ['prog', 'todo', 'done'].indexOf(cat(a)) - ['prog', 'todo', 'done'].indexOf(cat(b)) || a.rank - b.rank,
                )}
                cols={['key', 'summary', 'status', 'priority', 'assignee']}
              />
            ) : (
              <Empty
                small
                icon="package-open"
                title={c.n ? t('None here') : t('Nothing is in this release yet')}
                text={c.n ? undefined : t('Add the items that must go out together.')}
              />
            )}
          </section>
        </div>
        <div class="stackwide">
          {r.status === 'open' && c.n > 0 && <Ready p={p} r={r} l={l} dev={dev} />}
          <section class="panel">
            <h3>{t('Details')}</h3>
            <Row label={t('Release date')}>
              <DatePick
                value={r.date}
                disabled={off}
                onChange={(date) => put({ date })}
                late={r.status === 'open' && r.date && r.date < today()}
              />
            </Row>
            <Row label={t('Start')}>
              <DatePick value={r.start} disabled={off} onChange={(start) => put({ start })} />
            </Row>
            <Row label={t('Who looks after it')}>
              <Pick
                search
                clear
                disabled={off}
                value={r.ownerId}
                options={people(p.id).map((u) => userOpt(u.id))}
                onChange={(ownerId) => put({ ownerId: ownerId || null })}
                placeholder={t('Nobody')}
              />
            </Row>
            {r.description && (
              <Row label={t('What is in it, in one line')}>
                <p dir="auto">{r.description}</p>
              </Row>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
/** What would go wrong if it went out now. */
function Ready({ p, r, l, dev }) {
  const open = l.filter((i) => cat(i) !== 'done'),
    stuck = open.filter((i) => i.blockedBy.length || i.flagged),
    wait = l.filter((i) => i.approval),
    unmerged = l.filter((i) => cat(i) === 'done' && ['open', 'draft'].includes(i.pr?.state)),
    red = l.filter((i) => i.pr?.checks === 'failed' && i.pr.state !== 'merged'),
    code = (dev || []).length > 0,
    tests = l.some((i) => i.tests),
    failed = l.filter((i) => i.tests?.fail),
    unrun = l.filter((i) => i.tests && !i.tests.fail && i.tests.pass < i.tests.n),
    none = code ? l.filter((i) => cat(i) === 'done' && !i.pr) : [];
  const rows = [
    [open.length, t('{n} not finished', { n: plural(open.length, 'item is', 'items are') }), t('Every item is finished'), open],
    [stuck.length, t('{n} stuck', { n: plural(stuck.length, 'item is', 'items are') }), t('Nothing is stuck'), stuck],
    [wait.length, t('{n} waiting for approval', { n: plural(wait.length, 'item is', 'items are') }), t('No approval is missing'), wait],
    ...(code
      ? [
          [
            unmerged.length,
            t('{n} finished but not merged', { n: plural(unmerged.length, 'item is', 'items are') }),
            t('All finished code is merged'),
            unmerged,
          ],
          [red.length, t('{n} with failed checks', { n: plural(red.length, 'item', 'items') }), t('No checks have failed'), red],
        ]
      : []),
    ...(tests
      ? [
          [failed.length, t('{n} with a failed test', { n: plural(failed.length, 'item', 'items') }), t('No test failed'), failed],
          [
            unrun.length,
            t('{n} with tests still to run', { n: plural(unrun.length, 'item', 'items') }),
            t('Every test has a result'),
            unrun,
          ],
        ]
      : []),
  ];
  return (
    <section class="panel ready_">
      <header>
        <h3>{t('Before it goes out')}</h3>
        {p.can.edit && p.tabs.includes('tests') && (
          <Btn small icon="flask-conical" onClick={async () => (await import('./rounds.jsx')).roundFor(p, r)}>
            {t('Test it')}
          </Btn>
        )}
      </header>
      <ul>
        {rows.map(([n, bad, good, list], i) => (
          <li key={i} class={n ? 'no' : 'yes'}>
            <Icon n={n ? 'circle-alert' : 'circle-check'} s={18} />
            <div>
              {n ? bad : good}
              {n > 0 && (
                <small>
                  {list.slice(0, 6).map((x, k) => (
                    <>
                      {k > 0 && ' '}
                      <a
                        key={x.id}
                        class="key"
                        href={`#/i/${x.key}`}
                        onClick={(e) => {
                          e.preventDefault();
                          go(`${location.hash.slice(1).split('?')[0]}?item=${x.key}`);
                        }}
                      >
                        {x.key}
                      </a>
                    </>
                  ))}
                  {list.length > 6 && ` +${num(list.length - 6)}`}
                </small>
              )}
            </div>
          </li>
        ))}
        {none.length > 0 && (
          <li class="info">
            <Icon n="info" s={18} />
            <div>{t('{n} finished without a pull request', { n: plural(none.length, 'item was', 'items were') })}</div>
          </li>
        )}
      </ul>
    </section>
  );
}

// ---- release notes
const KINDS = [
  [/bug|defect|incident|خطأ|عطل|مشكلة/i, 'Fixed'],
  [/story|feature|request|قصة|ميزة|طلب/i, 'New'],
];
const kindOf = (i) => KINDS.find(([re]) => re.test(ty(i.typeId)?.name || ''))?.[1] || 'Improved';
function write(p, r, items, { keys, done, md }) {
  const l = inRelease(items, r.id).filter((i) => !done || cat(i) === 'done'),
    names = { New: t('New'), Improved: t('Improved'), Fixed: t('Fixed') },
    out = [`${md ? '## ' : ''}${p.name} ${r.name}${r.date ? ` (${fmtDay(r.date, true)})` : ''}`];
  if (r.description) out.push('', r.description);
  for (const k of ['New', 'Improved', 'Fixed']) {
    const x = l.filter((i) => kindOf(i) === k);
    if (x.length) out.push('', `${md ? '### ' : ''}${names[k]}`, ...x.map((i) => `- ${i.summary}${keys ? ` (${i.key})` : ''}`));
  }
  if (!l.length) out.push('', t('No finished items yet.'));
  return out.join('\n');
}
export const notes = (p, r, items) => show((done) => <Notes_ p={p} r={r} items={items} done={done} />);
function Notes_({ p, r, items, done }) {
  const [how, setHow] = useState({ keys: true, done: true, md: false }),
    [text, set] = useState(() => r.notes || write(p, r, items, how)),
    again = (x) => {
      const n = { ...how, ...x };
      setHow(n);
      set(write(p, r, items, n));
    };
  return (
    <Dialog
      title={t('Release notes for {name}', { name: r.name })}
      width={680}
      onClose={() => done()}
      foot={
        <>
          {p.can.release && (
            <Btn
              onClick={() =>
                attempt(async () => {
                  await api.patch(`/projects/${p.id}/releases/${r.id}`, { notes: text });
                  done();
                }, t('Saved'))
              }
            >
              {t('Save')}
            </Btn>
          )}
          <Btn kind="hot" icon="copy" onClick={() => copy(text).then(() => toast(t('Copied')))}>
            {t('Copy')}
          </Btn>
        </>
      }
    >
      <div class="flex mb">
        <Check on={how.done} onChange={(v) => again({ done: v })} label={t('Finished items only')} />
        <Check on={how.keys} onChange={(v) => again({ keys: v })} label={t('With item keys')} />
        <Check on={how.md} onChange={(v) => again({ md: v })} label="Markdown" />
        <span class="sp" />
        {r.notes && (
          <button type="button" class="link" onClick={() => again({})}>
            {t('Write it again from the items')}
          </button>
        )}
      </div>
      <Area value={text} onInput={set} rows={14} max={460} dir="auto" aria-label={t('Release notes')} />
    </Dialog>
  );
}
