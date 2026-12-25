// Rounds: going through the tests before work goes out, alone or shared out, with a bug from every step that fails.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  ago,
  api,
  attempt,
  cat,
  commas,
  cx,
  dots,
  fmtDay,
  go,
  grouped,
  num,
  plural,
  release,
  setQ,
  sprint,
  t,
  toast,
  today,
  uniq,
  use,
  useProjectItems,
  useSlim,
  useTestNews,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Bones,
  Btn,
  Check,
  Dialog,
  Drop,
  Empty,
  Ib,
  Icon,
  Inline,
  Input,
  Menu,
  Note,
  Oops,
  Person,
  Pick,
  PickList,
  Row,
  Seg,
  confirm,
  copy,
  layered,
  show,
  userOpt,
} from './ui.jsx';
import { Line, Pri, RESULTS, Result, people, userOpts } from './bits.jsx';
import { create } from './create.jsx';
import { FindItem } from './find.jsx';
import { StepsRead, nice, showTest } from './quality.jsx';
import { decide, inOrder, share } from '../shared/round.js';

const KINDS = ['pass', 'fail', 'blocked', 'skip'];
export const waiting = (r) => r.n - KINDS.reduce((n, k) => n + r[k], 0);
const count = (tests) => ({ n: tests.length, ...Object.fromEntries(KINDS.map((k) => [k, tests.filter((x) => x.result === k).length])) });
const SAID = {
  pass: (n) => t('{n} passed', { n }),
  fail: (n) => t('{n} failed', { n }),
  blocked: (n) => t('{n} blocked', { n }),
  skip: (n) => t('{n} skipped', { n }),
};
/** "7 passed · 1 failed · 4 waiting" */
export const said = (r) =>
  dots(...KINDS.map((k) => r[k] > 0 && SAID[k](num(r[k]))), waiting(r) > 0 && t('{n} waiting', { n: num(waiting(r)) }));
export const RoundBar = ({ r, h = 8 }) => (
  <span class="bar rbar" style={{ height: h }} role="img" aria-label={said(r)} data-tip={said(r)}>
    {KINDS.map((k) => r[k] > 0 && <i key={k} class={`is-${k}`} style={{ width: `${(r[k] / r.n) * 100}%` }} />)}
  </span>
);
const at = (p, id, n) => `/p/${p.key}/tests/rounds/${id}${n ? `?test=${n}` : ''}`;
/** What a round is for: a release, a sprint, or nothing. */
const Purpose = ({ p, r }) => {
  const v = release(r.releaseId),
    s = sprint(r.sprintId);
  return v ? (
    <a class="tag_" href={`#/p/${p.key}/releases/${v.id}`}>
      {t('Release {name}', { name: v.name })}
    </a>
  ) : s ? (
    <span class="tag_">{s.name}</span>
  ) : null;
};
const change = (p, r, body, said_) => attempt(() => api.patch(`/projects/${p.id}/rounds/${r.id}`, body), said_);

// ---- the list
export function Rounds({ p, lib, load }) {
  const open = lib.rounds.filter((r) => !r.closedAt),
    over = lib.rounds.filter((r) => r.closedAt),
    [all, setAll] = useState(false);
  if (!lib.rounds.length)
    return (
      <Empty
        icon="play"
        title={t('No rounds yet')}
        text={t(
          'A round is one time through the tests, for example before a release. Choose the tests, share them out, and see at once what passed and what did not.',
        )}
      >
        {p.can.edit && (
          <Btn kind="hot" icon="play" onClick={() => startRound(p, lib)}>
            {t('Start a round')}
          </Btn>
        )}
      </Empty>
    );
  const row = (r) => {
    const rest = waiting(r);
    return (
      <div class="rrow round" key={r.id}>
        <span class={cx('tile', r.closedAt ? (r.fail || r.blocked ? 'gray' : 'ok') : '')}>
          <Icon n={r.closedAt ? 'clipboard-check' : 'play'} s={18} />
        </span>
        <a class="rmain" href={`#${at(p, r.id)}`}>
          <b dir="auto">{r.name}</b>
          <small class="mut cut" dir="auto">
            {dots(
              r.place,
              r.closedAt
                ? t('finished {when}', { when: ago(r.closedAt) })
                : t('started by {name} {when}', { name: user(r.createdBy)?.name || t('Someone'), when: ago(r.createdAt) }),
            )}
          </small>
        </a>
        <span class="rfor">
          <Purpose p={p} r={r} />
        </span>
        <div class="relbar">
          <RoundBar r={r} />
          <small class="mut">{said(r)}</small>
        </div>
        {!r.closedAt && r.mine > 0 ? (
          <Btn small kind="hot" onClick={() => go(at(p, r.id))}>
            {t('{n} for you', { n: num(r.mine) })}
          </Btn>
        ) : (
          <Btn small onClick={() => go(at(p, r.id))}>
            {!r.closedAt && rest && p.can.edit ? t('Continue') : t('Open@do')}
          </Btn>
        )}
        <Menu
          align="end"
          button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: r.name })} {...b} />}
          items={() => more(p, lib, r, load)}
        />
      </div>
    );
  };
  return (
    <div class="rounds">
      {open.length > 0 && <div class="rlist">{open.map(row)}</div>}
      {over.length > 0 && (
        <>
          <h3 class="tover">{t('Finished rounds')}</h3>
          <div class="rlist">{(all ? over : over.slice(0, 12)).map(row)}</div>
          {!all && over.length > 12 && (
            <Btn small onClick={() => setAll(true)}>
              {t('Show {n} more', { n: num(over.length - 12) })}
            </Btn>
          )}
        </>
      )}
    </div>
  );
}
const read = (p, r) => (r.tests ? Promise.resolve(r) : attempt(() => api.get(`/projects/${p.id}/rounds/${r.id}`)));
/** The same tests again, or only those that did not pass. */
async function again(p, lib, r, bad) {
  const x = await read(p, r);
  if (!x) return;
  const l = x.tests.filter((y) => !bad || y.result !== 'pass');
  startRound(p, lib, { tests: l.map((y) => y.num), place: r.place, releaseId: r.releaseId, sprintId: r.sprintId });
}
/** What there is to do with a round, in its row and on its own page. */
const more = (p, lib, r, load, gone) => {
  const e = p.can.edit,
    rest = r.n - r.pass;
  return [
    {
      icon: 'copy',
      label: t('Copy a summary for the chat'),
      onClick: async () => {
        const x = await read(p, r);
        if (x) copy(summary(p, x)).then(() => toast(t('Summary copied')));
      },
    },
    { icon: 'link', label: t('Copy link'), onClick: () => copy(`${location.origin}/#${at(p, r.id)}`).then(() => toast(t('Link copied'))) },
    e && '-',
    e && !r.closedAt && { icon: 'pencil', label: t('Edit'), onClick: () => editRound(p, r).then((x) => x && load()) },
    e && !r.closedAt && { icon: 'list-plus', label: t('Add tests'), onClick: () => addTests(p, lib, r).then((x) => x && load()) },
    e && { icon: 'rotate-cw', label: t('Go through the same tests again'), onClick: () => again(p, lib, r) },
    e && rest > 0 && rest < r.n && { icon: 'rotate-cw', label: t('Only what did not pass, again'), onClick: () => again(p, lib, r, true) },
    e &&
      (r.closedAt
        ? { icon: 'undo-2', label: t('Open it again'), onClick: () => change(p, r, { closed: false }).then((x) => x && load()) }
        : { icon: 'check', label: t('Finish the round'), onClick: () => finish(p, r).then((x) => x && load()) }),
    (p.can.remove || (e && r.createdBy === S.me.id && waiting(r) === r.n)) && {
      icon: 'trash-2',
      label: t('Delete'),
      bad: true,
      onClick: async () => {
        if (
          !(await confirm(t('Delete {name}?', { name: r.name }), t('Every result in it goes too. This cannot be undone.'), t('Delete'), {
            bad: true,
          }))
        )
          return;
        if (await attempt(() => api.del(`/projects/${p.id}/rounds/${r.id}`), t('{name} was deleted', { name: r.name }))) {
          load();
          gone?.();
        }
      },
    },
  ];
};
/** The round in a few lines, for a chat or a mail. */
function summary(p, r) {
  const bad = r.tests.filter((x) => x.result === 'fail' || x.result === 'blocked');
  return [
    `${r.name}${r.place ? ` (${r.place})` : ''}`,
    said(r),
    ...bad.map(
      (x) =>
        `${x.result === 'fail' ? '✗' : '‖'} ${x.name}${x.bugs.length ? ` (${commas(x.bugs.map((i) => i.key))})` : ''}${x.note ? `: ${x.note.split('\n')[0]}` : ''}`,
    ),
    `${location.origin}/#${at(p, r.id)}`,
  ].join('\n');
}

// ---- starting one
/** The library as a list to tick, folder by folder. */
function Choose({ tests, on, set }) {
  return (
    <div class="tchoose">
      {[...grouped(tests, (x) => x.folder)].map(([folder, l]) => {
        const all = l.every((x) => on.has(x.num));
        return (
          <div key={folder}>
            <Check
              on={all}
              some={l.some((x) => on.has(x.num))}
              label={
                <b dir="auto">
                  {folder ? nice(folder) : t('In no folder')} <small>{num(l.length)}</small>
                </b>
              }
              onChange={(yes) => {
                const s = new Set(on);
                for (const x of l)
                  if (yes) s.add(x.num);
                  else s.delete(x.num);
                set(s);
              }}
            />
            {l.map((x) => (
              <div class="tchooserow" key={x.num}>
                <Check
                  on={on.has(x.num)}
                  label={<span dir="auto">{x.name}</span>}
                  onChange={(yes) => {
                    const s = new Set(on);
                    if (yes) s.add(x.num);
                    else s.delete(x.num);
                    set(s);
                  }}
                />
                <Result r={x.last} sign s={16} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
/** From a release: the round that runs for it, or a new one. */
export async function roundFor(p, r) {
  const lib = await attempt(() => api.get(`/projects/${p.id}/tests`)),
    runs = lib?.rounds.find((o) => !o.closedAt && o.releaseId === r.id);
  if (runs) go(at(p, runs.id));
  else if (lib?.tests.some((x) => !x.archivedAt)) startRound(p, lib, { releaseId: r.id });
  else if (lib) go(`/p/${p.key}/tests`);
}
const testers = (p) => people(p.id).filter((u) => u.role !== 'guest' || p.members.find((m) => m.userId === u.id)?.role !== 'viewer');
export const startRound = (p, lib, from = {}) =>
  show((done) => <Start p={p} lib={lib} from={from} done={done} />).then((id) => {
    if (id) go(at(p, id));
    return id;
  });
function Start({ p, lib, from, done }) {
  const tests = useMemo(() => lib.tests.filter((x) => !x.archivedAt).sort(inOrder), []),
    sprints = p.sprints.filter((s) => s.state !== 'closed').sort((a, b) => (b.state === 'active') - (a.state === 'active') || a.id - b.id),
    releases = p.releases.filter((r) => r.status === 'open').sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const touching = (w) => tests.filter((x) => (w[0] === 'r' ? x.releases : x.sprints).includes(Number(w.slice(1)))),
    guess = [...releases.map((r) => `r${r.id}`), ...sprints.map((s) => `s${s.id}`)].find((w) => touching(w).length) || '';
  const first = from.releaseId ? `r${from.releaseId}` : from.sprintId ? `s${from.sprintId}` : from.tests ? '' : guess;
  const [about, setAbout] = useState(first),
    [which, setWhich] = useState(from.tests ? 'these' : first && touching(first).length ? 'about' : 'all'),
    [name, setName] = useState(null),
    [place, setPlace] = useState(from.place || ''),
    [note, setNote] = useState(''),
    [who, setWho] = useState([]),
    [busy, setBusy] = useState(false);
  const sets = {
    these: from.tests && tests.filter((x) => from.tests.includes(x.num)),
    about: about && touching(about),
    all: tests,
    bad: tests.filter((x) => x.last === 'fail' || x.last === 'blocked'),
    top: tests.filter((x) => x.priority <= 2),
  };
  const [on, setOn] = useState(() => new Set(sets[which].map((x) => x.num)));
  const title = (w) =>
    w[0] === 'r'
      ? t('Before {name}', { name: release(Number(w.slice(1)))?.name })
      : w[0] === 's'
        ? sprint(Number(w.slice(1)))?.name
        : t('Round of {day}', { day: fmtDay(today()) });
  const say = {
    these: t('The ones you chose'),
    about: about && (about[0] === 'r' ? t('What this release touches') : t('What this sprint touches')),
    all: t('Every test'),
    bad: t('What did not pass last time'),
    top: t('Only the important ones'),
  };
  const choose = (k) => {
    setWhich(k);
    if (sets[k]) setOn(new Set(sets[k].map((x) => x.num)));
  };
  const list = tests.filter((x) => on.has(x.num)),
    given = share(
      list.map((x) => x.steps),
      who,
    ),
    send = async () => {
      setBusy(true);
      const r = await attempt(() =>
        api.post(`/projects/${p.id}/rounds`, {
          name: name?.trim() || title(about),
          note,
          place,
          releaseId: about[0] === 'r' ? Number(about.slice(1)) : null,
          sprintId: about[0] === 's' ? Number(about.slice(1)) : null,
          tests: [...on],
          people: who,
        }),
      );
      setBusy(false);
      if (r) done(r.id);
    };
  const places = uniq(lib.rounds.map((r) => r.place).filter(Boolean)).slice(0, 8);
  return (
    <Dialog
      title={t('Start a round')}
      width={900}
      onClose={() => done(null)}
      foot={
        <>
          <span class="mut">
            {dots(
              plural(list.length, 'test', 'tests'),
              plural(
                list.reduce((n, x) => n + x.steps, 0),
                'step',
                'steps',
              ),
            )}
          </span>
          <span class="sp" />
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" icon="play" busy={busy} disabled={!list.length} onClick={send}>
            {t('Start@do')}
          </Btn>
        </>
      }
    >
      <div class="tstart">
        <div>
          <Row label={t('What it is for')}>
            <Pick
              value={about}
              onChange={(w) => {
                setAbout(w);
                if (w && which !== 'these') {
                  setWhich('about');
                  setOn(new Set(touching(w).map((x) => x.num)));
                } else if (!w && which === 'about') choose('all');
              }}
              options={[
                ...releases.map((r) => ({
                  id: `r${r.id}`,
                  label: t('Release {name}', { name: r.name }),
                  hint: r.date ? fmtDay(r.date) : undefined,
                  node: <Icon n="package" s={16} />,
                })),
                ...sprints.map((s) => ({
                  id: `s${s.id}`,
                  label: s.name,
                  hint: s.state === 'active' ? t('Running') : undefined,
                  node: <Icon n="repeat" s={16} />,
                })),
                { id: '', label: t('Nothing special'), node: <Icon n="flask-conical" s={16} /> },
              ]}
            />
          </Row>
          <Row label={t('Name')}>
            <Input value={name ?? title(about)} maxLength={120} dir="auto" onInput={setName} />
          </Row>
          <Row label={t('Who does it')} help={!who.length && t('Leave it empty and anyone can take the next test.')}>
            <Pick
              multi
              clear
              value={who}
              onChange={setWho}
              placeholder={t('Anyone')}
              options={() => testers(p).map((u) => userOpt(u.id))}
            />
            {who.length > 0 && (
              <ul class="tshare">
                {who.map((id) => {
                  const mine = list.filter((_, n) => given[n] === id);
                  return (
                    <li key={id}>
                      <Person id={id} />
                      <small class="mut">
                        {dots(
                          plural(mine.length, 'test', 'tests'),
                          plural(
                            mine.reduce((n, x) => n + x.steps, 0),
                            'step',
                            'steps',
                          ),
                        )}
                      </small>
                    </li>
                  );
                })}
              </ul>
            )}
          </Row>
          <Row label={t('Where')}>
            <Input
              value={place}
              maxLength={120}
              dir="auto"
              onInput={setPlace}
              placeholder={t('For example: staging, on an iPhone')}
              list="tplaces"
            />
            <datalist id="tplaces">
              {places.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </Row>
          <Row label={t('Good to know')}>
            <Area rows={2} value={note} onInput={setNote} dir="auto" placeholder={t('An account to use, what to watch for')} />
          </Row>
        </div>
        <div>
          <Row label={t('Which tests')}>
            <Pick
              value={which}
              onChange={choose}
              options={Object.keys(say)
                .filter((k) => sets[k])
                .map((k) => ({ id: k, label: say[k], hint: num(sets[k].length) }))}
            />
          </Row>
          <Choose tests={tests} on={on} set={setOn} />
        </div>
      </div>
    </Dialog>
  );
}
const addTests = (p, lib, r) => show((done) => <Add p={p} lib={lib} r={r} done={done} />);
function Add({ p, lib, r, done }) {
  const [x, setX] = useState(r.tests ? r : null),
    [on, set] = useState(new Set());
  useEffect(() => {
    if (!x) read(p, r).then(setX);
  }, []);
  const l = x && lib.tests.filter((y) => !y.archivedAt && !x.tests.some((z) => z.num === y.num)).sort(inOrder);
  return (
    <Dialog
      title={t('Add tests to {name}', { name: r.name })}
      width={560}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!on.size} onClick={async () => (await change(p, r, { add: [...on] })) && done(true)}>
            {on.size ? t('Add {n}', { n: plural(on.size, 'test', 'tests') }) : t('Add')}
          </Btn>
        </>
      }
    >
      {!l ? <Bones n={5} /> : l.length ? <Choose tests={l} on={on} set={set} /> : <p class="say">{t('Every test is in it already.')}</p>}
    </Dialog>
  );
}
const editRound = (p, r) => show((done) => <Edit p={p} r={r} done={done} />);
function Edit({ p, r, done }) {
  const [v, set] = useState({ name: r.name, place: r.place, note: r.note }),
    put = (k) => (x) => set((o) => ({ ...o, [k]: x }));
  return (
    <Dialog
      title={t('Edit the round')}
      width={480}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim()} onClick={async () => (await change(p, r, v)) && done(true)}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} need>
        <Input autofocus value={v.name} maxLength={120} dir="auto" onInput={put('name')} />
      </Row>
      <Row label={t('Where')}>
        <Input value={v.place} maxLength={120} dir="auto" onInput={put('place')} placeholder={t('For example: staging, on an iPhone')} />
      </Row>
      <Row label={t('Good to know')}>
        <Area value={v.note} dir="auto" onInput={put('note')} />
      </Row>
    </Dialog>
  );
}
/** Ends a round, after a look at how it went. */
const finish = async (p, r) => {
  const x = await read(p, r);
  return x && show((done) => <Finish p={p} r={{ ...x, ...count(x.tests) }} done={done} />);
};
function Finish({ p, r, done }) {
  const rest = waiting(r),
    bad = r.tests.filter((x) => x.result === 'fail' || x.result === 'blocked'),
    lonely = bad.filter((x) => x.result === 'fail' && !x.bugs.length);
  return (
    <Dialog
      title={t('Finish {name}', { name: r.name })}
      width={540}
      onClose={() => done(null)}
      foot={
        <>
          <Btn icon="copy" onClick={() => copy(summary(p, r)).then(() => toast(t('Summary copied')))}>
            {t('Copy a summary')}
          </Btn>
          <span class="sp" />
          <Btn onClick={() => done(null)}>{t('Not yet')}</Btn>
          <Btn
            kind="hot"
            icon="check"
            onClick={async () => (await change(p, r, { closed: true }, t('{name} is finished', { name: r.name }))) && done(true)}
          >
            {t('Finish the round')}
          </Btn>
        </>
      }
    >
      <RoundBar r={r} h={12} />
      <p class="say">{said(r)}</p>
      {rest > 0 && <Note tone="warn">{t('{n} without a result will stay marked as not run.', { n: plural(rest, 'test', 'tests') })}</Note>}
      {lonely.length > 0 && (
        <Note tone="warn">{t('Failed, but there is no bug for it yet: {list}', { list: commas(lonely.map((x) => x.name)) })}</Note>
      )}
      {bad.length > 0 && (
        <ul class="tbad">
          {bad.map((x) => (
            <li key={x.num}>
              <Result r={x.result} sign />
              <span dir="auto">{x.name}</span>
              <small class="mut">{commas(x.bugs.map((i) => i.key))}</small>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// ---- going through one
const SHOWN = {
  all: () => true,
  mine: (x) => x.userId === S.me.id,
  left: (x) => !x.result,
  bad: (x) => x.result === 'fail' || x.result === 'blocked',
};
/** Reads the round and keeps it fresh. An answer that was on its way while something was written here is older than what was written, so it is left out. */
function useRound(p, id) {
  const [d, set] = useState(null),
    [err, setErr] = useState(null),
    run = useRef({ n: 0, writing: 0 });
  const url = `/projects/${p.id}/rounds/${id}`,
    load = () => {
      const n = ++run.current.n;
      return api.get(url).then((x) => {
        if (n === run.current.n && !run.current.writing) set(x);
      }, setErr);
    };
  useEffect(() => {
    load();
  }, [id]);
  useTestNews(p.id, load);
  /** Writes something about one test and puts what the server says about it in the list. */
  const write = async (path, body) => {
    run.current.writing++;
    run.current.n++;
    const r = await attempt(() => api.post(`${url}/${path}`, body));
    run.current.writing--;
    if (r) set((o) => o && { ...o, tests: o.tests.map((x) => (x.num === r.num ? r : x)) });
    else load();
    return r;
  };
  return { d, err, load, write };
}
export function Round({ p, id, lib }) {
  const { d, err, load, write } = useRound(p, id),
    slim = useSlim(),
    cur = Number(use(() => S.route.q.test)) || null,
    [only, setOnly] = useState('all'),
    keys = useRef();
  useProjectItems(p.id);
  const back = () => go(`/p/${p.key}/tests/rounds`),
    e = p.can.edit && d && !d.closedAt,
    open = (n) => setQ({ test: n || null });
  const list = (d?.tests || []).filter(SHOWN[only]),
    x = d?.tests.find((y) => y.num === cur);
  /** The next one that waits: first mine, then anybody's, looking forward from here. */
  const next = (from) => {
    const l = d.tests,
      k = l.findIndex((y) => y.num === from),
      round = [...l.slice(k + 1), ...l.slice(0, Math.max(0, k))].filter((y) => !y.result && y.num !== from);
    return (round.find((y) => y.userId === S.me.id) || round.find((y) => !y.userId) || (only !== 'mine' && round[0]) || null)?.num;
  };
  useEffect(() => {
    if (d && !slim && !d.tests.some((y) => y.num === cur) && d.tests.length) open(next(null) || d.tests[0].num);
  }, [!!d, slim, cur]);
  const step = (k) => {
    const n = list.findIndex((y) => y.num === cur),
      to = list[n < 0 ? 0 : n + k];
    if (to) open(to.num);
  };
  const mark = async (y, r) => {
    const was = { result: y.result, steps: y.marks },
      same = y.result === r,
      ok = await write('result', { num: y.num, result: same ? null : r });
    if (!ok || same) return;
    if (r === 'pass' || r === 'skip') {
      const to = next(y.num);
      toast(`T${y.num} ${t(RESULTS[r][0])}`, {
        undo: () => write('result', { num: y.num, ...(was.result ? { result: was.result } : { result: null }) }).then(() => open(y.num)),
      });
      if (to) open(to);
      else if (slim) open(null);
    } else setTimeout(() => document.querySelector('.trun .tnote')?.focus(), 60);
  };
  keys.current = (k) => {
    if (k === 'j' || k === 'k') return (step(k === 'j' ? 1 : -1), true);
    const r = { p: 'pass', f: 'fail', b: 'blocked', s: 'skip' }[k];
    if (!r || !e || !x) return false;
    mark(x, r);
    return true;
  };
  useEffect(() => {
    const on = (ev) => {
      if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat || layered()) return;
      if (ev.target.closest?.('input:not([type=checkbox]),textarea,select,[contenteditable=true]')) return;
      const k = ev.code?.startsWith('Key') ? ev.code.slice(3).toLowerCase() : '';
      if (!k || !keys.current(k)) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    addEventListener('keydown', on, true);
    return () => removeEventListener('keydown', on, true);
  }, []);
  if (err && !d) return <Oops e={err} again={err.code === 'no_round' ? undefined : load} />;
  if (!d)
    return (
      <div class="mt">
        <Bones n={7} h={40} />
      </div>
    );
  const r = { ...d, ...count(d.tests) },
    rest = waiting(r),
    alone = slim && x;
  const seg = (k, name) => {
    const n = d.tests.filter(SHOWN[k]).length;
    return (
      (n > 0 || k === 'all') && {
        id: k,
        label: (
          <>
            {name}
            <span class="segn">{num(n)}</span>
          </>
        ),
      }
    );
  };
  return (
    <div class="mt tround">
      {!alone && (
        <header class="rbhead tight">
          <Ib n="arrow-left" label={t('All rounds')} onClick={back} />
          <h2 dir="auto">
            <Inline value={r.name} disabled={!e} label={t('Name')} onSave={(v) => v && change(p, r, { name: v }).then(load)} />
          </h2>
          <Purpose p={p} r={r} />
          {r.place && (
            <span class="mut tplace" dir="auto">
              <Icon n="map-pin" s={15} />
              {r.place}
            </span>
          )}
          <span class="sp" />
          {e && (
            <Btn kind={rest ? undefined : 'hot'} icon="check" onClick={() => finish(p, r).then((y) => y && load())}>
              {t('Finish the round')}
            </Btn>
          )}
          <Menu align="end" button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />} items={() => more(p, lib, r, load, back)} />
        </header>
      )}
      {!alone && (
        <div class="tsum">
          <RoundBar r={r} h={10} />
          <span>{said(r)}</span>
        </div>
      )}
      {!alone && r.closedAt && (
        <Note
          icon="clipboard-check"
          end={
            p.can.edit && (
              <button type="button" class="link" onClick={() => change(p, r, { closed: false }).then(load)}>
                {t('Open it again')}
              </button>
            )
          }
        >
          {t('{name} finished this round {when}.', { name: user(r.closedBy)?.name || t('Someone'), when: ago(r.closedAt) })}
        </Note>
      )}
      {!alone && r.note && !r.closedAt && <Note>{r.note}</Note>}
      <div class="tcols">
        {!alone && (
          <section class="tside_" aria-label={t('Tests of this round')}>
            <Seg
              value={only}
              onChange={setOnly}
              label={t('Which tests')}
              options={[seg('all', t('All')), seg('mine', t('Mine')), seg('left', t('Waiting')), seg('bad', t('Not passed'))].filter(
                Boolean,
              )}
            />
            <div class="tqueue">
              {[...grouped(list, (y) => y.folder)].map(([folder, l]) => (
                <div key={folder}>
                  <h4 dir="auto">{folder ? nice(folder) : t('In no folder')}</h4>
                  {l.map((y) => (
                    <button
                      type="button"
                      key={y.num}
                      class={cx(y.num === cur && 'on')}
                      aria-current={y.num === cur ? 'true' : undefined}
                      onClick={() => open(y.num)}
                    >
                      <Result r={y.result} sign />
                      <span dir="auto">{y.name}</span>
                      {y.bugs.length > 0 && <Icon n="bug" s={14} />}
                      {y.userId && <Avatar id={y.userId} size={22} />}
                    </button>
                  ))}
                </div>
              ))}
              {!list.length && <p class="mut">{t('Nothing here.')}</p>}
            </div>
          </section>
        )}
        {x && (
          <Run
            key={x.num}
            p={p}
            o={r}
            x={x}
            e={e}
            write={write}
            mark={(k) => mark(x, k)}
            load={load}
            slim={slim}
            place={[d.tests.indexOf(x) + 1, d.tests.length]}
            back={() => open(null)}
            step={step}
          />
        )}
      </div>
    </div>
  );
}
const STEP = [
  ['pass', 'check'],
  ['fail', 'x'],
  ['blocked', 'pause'],
];
/** One test of the round, with a mark for each step. */
function Run({ p, o, x, e, write, mark, load, slim, place, back, step }) {
  const [note, setNote] = useState(x.note),
    typed = useRef(false),
    live = useRef();
  useEffect(() => {
    if (!typed.current) setNote(x.note);
  }, [x.note]);
  const keep = async () => {
    if (!typed.current) return true;
    typed.current = false;
    return note === x.note || write('result', { num: x.num, note });
  };
  live.current = keep;
  useEffect(() => () => live.current(), []); // the note is kept when the next test opens
  const markStep = (n, k) => {
    const marks = x.steps.map((_, m) => x.marks[m] ?? null);
    marks[n] = marks[n] === k ? null : k;
    write('result', { num: x.num, steps: marks, ...(typed.current && { note }) });
    typed.current = false;
    if (decide(marks) === 'fail' && x.result !== 'fail') setTimeout(() => document.querySelector('.trun .tnote')?.focus(), 60);
  };
  const cover = use(() => x.items.map((id) => S.items.get(id)).filter(Boolean));
  const report = async () => {
    await keep();
    const bugType = p.types.find((y) => y.icon === 'bug' && y.level === 0) || p.types.find((y) => y.level === 0),
      from = cover[0],
      i = await create({
        projectId: p.id,
        typeId: bugType?.id,
        summary: note.trim().split('\n')[0].slice(0, 160) || x.name,
        description: bugText(o, x, note),
        priority: x.priority,
        assigneeId: from?.assigneeId ?? null,
        parentId: from?.parentId ?? null,
        components: from?.components || [],
        releases: o.releaseId ? [o.releaseId] : from?.releases || [],
        sprintId: from && cat(from) !== 'done' ? from.sprintId : (p.sprints.find((s) => s.state === 'active')?.id ?? null),
      });
    if (i) await write('bug', { num: x.num, item: i.key });
  };
  const wrong = x.result === 'fail' || x.result === 'blocked';
  return (
    <article class="trun" aria-label={x.name}>
      <header>
        {slim && <Ib n="arrow-left" label={t('All tests of this round')} onClick={back} />}
        <button type="button" class="key" data-tip={t('Open the test')} onClick={() => showTest(p, x.num)}>{`T${x.num}`}</button>
        {!slim && x.folder && (
          <span class="mut cut" dir="auto">
            {nice(x.folder)}
          </span>
        )}
        <Pri p={x.priority} />
        <span class="sp" />
        {e ? (
          <Drop
            align="end"
            button={(b) => (
              <button type="button" class="facebtn" aria-label={`${t('Given to')}: ${user(x.userId)?.name || t('Anyone')}`} {...b}>
                <Avatar id={x.userId} size={26} />
              </button>
            )}
          >
            {(close) => (
              <PickList
                search
                options={userOpts(p.id).filter((u) => !u.id || testers(p).some((y) => y.id === u.id))}
                value={x.userId}
                close={close}
                onChange={(u) => change(p, o, { give: { nums: [x.num], userId: u } }).then(load)}
              />
            )}
          </Drop>
        ) : (
          <Avatar id={x.userId} size={26} />
        )}
        <small class="mut nowrap">{t('{n} of {max}', { n: place[0], max: place[1] })}</small>
        <Ib n="chevron-up" s={17} label={t('Previous test')} onClick={() => step(-1)} />
        <Ib n="chevron-down" s={17} label={t('Next test')} onClick={() => step(1)} />
      </header>
      <h3 dir="auto">{x.name}</h3>
      {cover.length > 0 && (
        <div class="tchecks">
          {cover.map((i) => (
            <Line key={i.id} i={i} face={false} />
          ))}
        </div>
      )}
      {x.again && e && (
        <Note
          tone="ok"
          end={
            <Btn small icon="rotate-cw" onClick={() => write('result', { num: x.num, result: null })}>
              {t('Try it again')}
            </Btn>
          }
        >
          {t('Its bug is finished.')}
        </Note>
      )}
      {x.changed && <Note>{t('This test was changed after it was tried. You see it as it was then.')}</Note>}
      {x.ready && (
        <p class="tneeds" dir="auto">
          <b>{t('Before you start')}</b>
          {x.ready}
        </p>
      )}
      {!x.steps.length ? (
        <StepsRead steps={[]} />
      ) : (
        <ol class="tdo">
          {x.steps.map((s, n) => (
            <li key={n} class={x.marks[n] ? `is-${x.marks[n]}` : ''}>
              <span class="tsn">{n + 1}</span>
              <div>
                {s.do && <p dir="auto">{s.do}</p>}
                {s.see && (
                  <p class="see" dir="auto">
                    {s.see}
                  </p>
                )}
              </div>
              {e ? (
                <span class="tmarks" role="group" aria-label={t('Step {n}', { n: n + 1 })}>
                  {STEP.map(([k, icon]) => (
                    <button
                      type="button"
                      key={k}
                      class={cx(`is-${k}`, x.marks[n] === k && 'on')}
                      aria-pressed={x.marks[n] === k}
                      aria-label={t(RESULTS[k][0])}
                      data-tip={t(RESULTS[k][0])}
                      onClick={() => markStep(n, k)}
                    >
                      <Icon n={icon} s={16} w={2.4} />
                    </button>
                  ))}
                </span>
              ) : (
                x.marks[n] && <Result r={x.marks[n]} sign />
              )}
            </li>
          ))}
        </ol>
      )}
      {(e || x.note) && (
        <Row label={wrong ? t('What happened') : t('Note')} wide>
          {e ? (
            <Area
              class="tnote"
              rows={2}
              value={note}
              maxLength={4000}
              dir="auto"
              placeholder={wrong ? t('What you saw instead, and on which phone or browser') : t('Anything worth keeping')}
              onInput={(v) => {
                typed.current = true;
                setNote(v);
              }}
              onBlur={keep}
            />
          ) : (
            <p dir="auto" class="tsaid">
              {x.note}
            </p>
          )}
        </Row>
      )}
      {(wrong || x.bugs.length > 0) && (
        <div class="tbugs">
          {x.bugs.map((i) => (
            <Line
              key={i.id}
              i={S.items.get(i.id) || i}
              last={
                e && (
                  <Ib
                    n="x"
                    s={15}
                    label={t('Remove {key}', { key: i.key })}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      write('bug', { num: x.num, item: i.key, on: false });
                    }}
                  />
                )
              }
            />
          ))}
          {p.can.edit && (
            <div class="flex">
              {p.can.create && (
                <Btn icon="bug" kind={x.result === 'fail' && !x.bugs.length ? 'hot' : undefined} onClick={report}>
                  {x.bugs.length ? t('Another bug') : t('Make a bug')}
                </Btn>
              )}
              <FindItem
                skip={x.bugs.map((i) => i.id)}
                onPick={(i) => write('bug', { num: x.num, item: i.key })}
                button={(b) => (
                  <Btn kind="quiet" icon="link" {...b}>
                    {t('Link an existing item')}
                  </Btn>
                )}
              />
            </div>
          )}
        </div>
      )}
      {x.at && x.result && <p class="mut tby">{t('{name}, {when}', { name: user(x.byId)?.name || t('Someone'), when: ago(x.at) })}</p>}
      {e && (
        <footer role="group" aria-label={t('Result')}>
          {KINDS.map((k) => (
            <button
              type="button"
              key={k}
              class={cx('btn tdone', `is-${k}`, x.result === k && 'on')}
              aria-pressed={x.result === k}
              onClick={async () => {
                await keep();
                mark(k);
              }}
            >
              <Icon n={RESULTS[k][1]} s={18} w={2} />
              {t(RESULTS[k][0])}
              <kbd class="nophone">{k[0].toUpperCase()}</kbd>
            </button>
          ))}
        </footer>
      )}
    </article>
  );
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const paras = (s) =>
  s
    .split(/\n+/)
    .filter((y) => y.trim())
    .map((y) => `<p>${esc(y)}</p>`)
    .join('');
/** What a bug says about the test it comes from: how to get there, what should have happened, and what did. */
function bugText(o, x, note) {
  const bad = x.steps.findIndex((_, n) => x.marks[n] === 'fail' || x.marks[n] === 'blocked'),
    way = bad < 0 ? x.steps : x.steps.slice(0, bad + 1),
    want = way.at(-1)?.see;
  return [
    note.trim() && `<h3>${t('What happened')}</h3>${paras(note)}`,
    way.some((s) => s.do) &&
      `<h3>${t('Steps to see it')}</h3>${x.ready ? paras(x.ready) : ''}<ol>${way
        .filter((s) => s.do)
        .map((s) => `<li><p>${esc(s.do)}</p></li>`)
        .join('')}</ol>`,
    want && `<h3>${t('What should happen')}</h3>${paras(want)}`,
    `<p>${esc(dots(t('Found by test {key}', { key: `T${x.num}` }), o.name, o.place))}</p>`,
  ]
    .filter(Boolean)
    .join('');
}
