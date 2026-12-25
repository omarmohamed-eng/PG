// Tests people do by hand: the library in its folders, one test with its steps, and which items have no test yet. Rounds are in rounds.jsx.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  ago,
  api,
  attempt,
  bump,
  cat,
  commas,
  cx,
  dots,
  finds,
  fmtFull,
  go,
  grouped,
  norm,
  num,
  plural,
  t,
  toast,
  ty,
  uniq,
  use,
  useGet,
  useLocal,
  usePhone,
  useProjectItems,
  useSlim,
  useTestNews,
  site,
  leaveTo,
} from './lib.js';
import {
  Area,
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
  chooseFiles,
  confirm,
  copy,
  prompt,
  show,
} from './ui.jsx';
import { Key, Line, Pri, RESULTS, Result, priOpts, typeOpts } from './bits.jsx';
import { Head } from './settings.jsx';
import { FindItem } from './find.jsx';
import { Stat } from './charts.jsx';
import { Round, Rounds, startRound } from './rounds.jsx';
import { stepsFrom, parseCsv, testsFrom, testsOf } from '../shared/sheet.js';
import { inOrder } from '../shared/round.js';

// ---- the tests and rounds of a project, kept while the program is open
const kept = new Map();
export function useLibrary(p) {
  const [err, setErr] = useState(null);
  const load = () =>
    api.get(`/projects/${p.id}/tests`).then((d) => {
      kept.set(p.id, d);
      setErr(null);
      bump();
    }, setErr);
  useEffect(() => {
    load();
  }, [p.id]);
  useTestNews(p.id, load);
  return [use(() => kept.get(p.id)), err, load];
}
export const nice = (folder) => folder.split('/').join(' / ');
/** Every folder there is, and the ones above it. */
const foldersOf = (tests) =>
  uniq(tests.flatMap((x) => (x.folder ? x.folder.split('/').map((_, n, l) => l.slice(0, n + 1).join('/')) : []))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
const within = (x, dir) => x.folder === dir || (dir !== '' && x.folder.startsWith(`${dir}/`));
const linkTo = (p, x) => `/p/${p.key}/tests/${x}`;
const many = (p, body, said) => attempt(() => api.post(`/projects/${p.id}/tests/many`, body), said);

const VIEWS = [
  ['', T('Library')],
  ['rounds', T('Rounds')],
  ['cover', T('Coverage')],
];
export function Tests({ p }) {
  const at = use(() => S.route.parts[3]),
    round = Number(use(() => S.route.parts[4])),
    [lib, err, load] = useLibrary(p),
    { ready } = useProjectItems(p.id), // the items that tests cover
    place = useState(null); // the open folder
  if (err && !lib) return <Oops e={err} again={load} />;
  if (!lib || !ready)
    return (
      <div class="mt">
        <Bones n={7} h={40} />
      </div>
    );
  if (at === 'rounds' && round) return <Round key={round} p={p} id={round} lib={lib} />;
  const view = at === 'rounds' || at === 'cover' ? at : '',
    running = lib.rounds.filter((r) => !r.closedAt).length,
    e = p.can.edit;
  if (!lib.tests.length) return <First p={p} load={load} />;
  return (
    <div class="mt">
      <Head title={t('Tests')} about={t('What someone checks by hand before work goes out.')}>
        <Seg
          value={view}
          onChange={(x) => go(`/p/${p.key}/tests${x && `/${x}`}`)}
          label={t('What to show')}
          options={VIEWS.map(([id, name]) => ({
            id,
            label: (
              <>
                {t(name)}
                {id === 'rounds' && running > 0 && <span class="segn">{num(running)}</span>}
              </>
            ),
          }))}
        />
        {!view && (
          <Menu
            align="end"
            button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />}
            items={[
              e && { icon: 'clipboard-paste', label: t('Bring tests from a sheet'), onClick: () => bringTests(p, load) },
              {
                icon: 'download',
                label: t('Table for Excel (CSV)'),
                onClick: () => {
                  location.href = `/api/projects/${p.id}/tests.csv`;
                },
              },
            ]}
          />
        )}
        {e && (
          <>
            {!view && (
              <Btn icon="plus" onClick={() => writeTest(p, { folder: place[0] === OLD ? '' : place[0] || '' }).then(load)}>
                {t('New test')}
              </Btn>
            )}
            {view !== 'cover' && (
              <Btn kind="hot" icon="play" onClick={() => startRound(p, lib)}>
                {t('Start a round')}
              </Btn>
            )}
          </>
        )}
      </Head>
      {view === 'rounds' ? (
        <Rounds p={p} lib={lib} load={load} />
      ) : view === 'cover' ? (
        <Coverage p={p} lib={lib} load={load} />
      ) : (
        <Library p={p} lib={lib} load={load} at={place} />
      )}
      {Number(at) > 0 && <TestDialog key={at} p={p} num={Number(at)} close={() => leaveTo(`/p/${p.key}/tests`)} />}
    </div>
  );
}
function First({ p, load }) {
  return (
    <Empty
      icon="flask-conical"
      title={t('No tests yet')}
      text={t(
        'A test is a few steps and what should happen after each of them. Before a release you go through the tests together, and a step that fails becomes a bug with one press.',
      )}
    >
      {p.can.edit && (
        <div class="flex">
          <Btn kind="hot" icon="plus" onClick={() => writeTest(p).then(load)}>
            {t('Write the first test')}
          </Btn>
          <Btn icon="clipboard-paste" onClick={() => bringTests(p, load)}>
            {t('Bring tests from a sheet')}
          </Btn>
        </div>
      )}
    </Empty>
  );
}

// ---- the library
const OLD = '\0old';
const PART = 200;
/** "12", "T12" or words of the name. */
const isHit = (x, q) => !q || `t${x.num}` === norm(q) || String(x.num) === q.trim() || finds(x.name, q);
export const Covers = ({ ids, max = 2 }) => {
  const l = use(() => ids.map((id) => S.items.get(id)).filter(Boolean));
  return (
    <span class="tcover">
      {l.slice(0, max).map((i) => (
        <Key key={i.id} i={i} />
      ))}
      {l.length > max && (
        <small class="mut" data-tip={commas(l.slice(max).map((i) => i.key))}>
          <bdi dir="ltr">+{l.length - max}</bdi>
        </small>
      )}
    </span>
  );
};
function Library({ p, lib, load, at: [dir_, setDir] }) {
  const slim = useSlim(),
    [q, setQ] = useState(''),
    [only, setOnly] = useState([]),
    [picked, setPicked] = useState([]),
    [limit, setLimit] = useState(PART),
    last = useRef(null),
    e = p.can.edit,
    ticks = e && !usePhone();
  const [tests, old] = useMemo(() => [lib.tests.filter((x) => !x.archivedAt).sort(inOrder), lib.tests.filter((x) => x.archivedAt)], [lib]),
    dirs = useMemo(() => foldersOf(tests), [tests]),
    dir =
      dir_ === null || dirs.includes(dir_) || (dir_ === OLD && old.length) || (dir_ === '' && tests.some((x) => !x.folder)) ? dir_ : null;
  useEffect(() => setLimit(PART), [dir, q, only]);
  const shown = (dir === OLD ? old : tests).filter(
      (x) => (dir === null || dir === OLD || within(x, dir)) && (!only.length || only.includes(x.last || 'none')) && isHit(x, q),
    ),
    on = picked.filter((n) => shown.some((x) => x.num === n)),
    groups = grouped(shown.slice(0, limit), (x) => x.folder),
    pick = (n, ev) => {
      const order = shown.map((x) => x.num),
        a = order.indexOf(last.current),
        b = order.indexOf(n);
      if (ev?.shiftKey && a >= 0) setPicked(uniq([...picked, ...order.slice(Math.min(a, b), Math.max(a, b) + 1)]));
      else setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n]);
      last.current = n;
    },
    all = (l, yes) => {
      const ns = l.map((x) => x.num);
      setPicked(yes ? uniq([...picked, ...ns]) : picked.filter((n) => !ns.includes(n)));
    };
  const options = [
    { id: null, label: t('All tests'), hint: num(tests.length), node: <Icon n="flask-conical" s={16} /> },
    ...(dirs.length && tests.some((x) => !x.folder)
      ? [{ id: '', label: t('In no folder'), hint: num(tests.filter((x) => !x.folder).length), node: <Icon n="folder-minus" s={16} /> }]
      : []),
    ...dirs.map((d) => ({
      id: d,
      label: nice(d),
      name: d.split('/').at(-1),
      deep: d.split('/').length - 1,
      hint: num(tests.filter((x) => within(x, d)).length),
      node: <Icon n="folder" s={16} />,
    })),
    ...(old.length ? [{ id: OLD, label: t('Archive@place'), hint: num(old.length), node: <Icon n="archive" s={16} /> }] : []),
  ];
  const rename = async (d) => {
    const to = await prompt(t('Name of the folder'), {
      value: nice(d),
      text: t('Put a / between folders to keep one inside the other.'),
    });
    if (to && to !== nice(d) && (await many(p, { from: d, folder: to }))) {
      setDir(null);
      load();
    }
  };
  const row = (x) => (
    <div
      key={x.num}
      class={cx('trow', on.includes(x.num) && 'picked')}
      onClick={(ev) => ev.target.closest('a,button,input') || go(linkTo(p, x.num))}
    >
      {ticks && (
        <input
          type="checkbox"
          class="box"
          checked={on.includes(x.num)}
          aria-label={t('Select {key}', { key: `T${x.num}` })}
          onClick={(ev) => pick(x.num, ev)}
          onChange={() => {}}
        />
      )}
      <span class="key">{`T${x.num}`}</span>
      <a class="tname" dir="auto" href={`#${linkTo(p, x.num)}`}>
        {x.name}
      </a>
      <Covers ids={x.items} />
      <small class={cx('tsteps', !x.steps && 'warn-ink')}>{x.steps ? plural(x.steps, 'step', 'steps') : t('No steps yet')}</small>
      <Pri p={x.priority} />
      <span class="tlast" data-tip={x.lastAt ? fmtFull(x.lastAt) : undefined}>
        <Result r={x.last} />
      </span>
    </div>
  );
  return (
    <div class="tlib">
      {!slim && dirs.length > 0 && (
        <aside class="tdirs" aria-label={t('Folders')}>
          {options.map((o) => (
            <div key={o.id} class={cx('tdir', o.id === dir && 'on')} style={o.deep ? { '--deep': o.deep } : undefined}>
              <button type="button" aria-pressed={o.id === dir} onClick={() => setDir(o.id)}>
                {o.node}
                <span class="cut" dir="auto">
                  {o.name || o.label}
                </span>
                <small>{o.hint}</small>
              </button>
              {e && o.name && (
                <Menu
                  align="end"
                  button={(b) => <Ib n="ellipsis" s={15} label={t('More for {name}', { name: o.label })} {...b} />}
                  items={[
                    { icon: 'plus', label: t('New test here'), onClick: () => writeTest(p, { folder: o.id }).then(load) },
                    {
                      icon: 'play',
                      label: t('Start a round with these'),
                      onClick: () => startRound(p, lib, { tests: tests.filter((x) => within(x, o.id)).map((x) => x.num) }),
                    },
                    { icon: 'pencil', label: t('Rename or move'), onClick: () => rename(o.id) },
                  ]}
                />
              )}
            </div>
          ))}
        </aside>
      )}
      <section class="tlist">
        <div class="tbar">
          <label class="find box">
            <Icon n="search" s={16} />
            <input
              data-find
              value={q}
              onInput={(ev) => setQ(ev.currentTarget.value)}
              placeholder={t('Find a test')}
              aria-label={t('Find a test')}
            />
          </label>
          {slim && options.length > 1 && <Pick small value={dir} options={options} onChange={setDir} label={t('Folder')} />}
          <Pick
            small
            multi
            clear
            value={only}
            onChange={setOnly}
            label={t('Newest result')}
            placeholder={t('Any result')}
            options={['fail', 'blocked', 'none', 'pass'].map((r) => ({
              id: r,
              label: t(RESULTS[r][0]),
              hint: num(tests.filter((x) => (x.last || 'none') === r).length),
              node: <Result r={r} sign />,
            }))}
          />
        </div>
        {[...groups].map(([folder, l]) => (
          <div class="tgroup" key={folder}>
            <header>
              {ticks && (
                <Check
                  on={l.every((x) => on.includes(x.num))}
                  some={l.some((x) => on.includes(x.num))}
                  onChange={(yes) => all(l, yes)}
                  aria-label={t('Select all in {name}', { name: folder ? nice(folder) : t('In no folder') })}
                />
              )}
              <h3 dir="auto">{folder ? nice(folder) : dirs.length ? t('In no folder') : t('All tests')}</h3>
              <small class="mut">{num(l.length)}</small>
            </header>
            <div class="trows">{l.map(row)}</div>
          </div>
        ))}
        {!shown.length && <Empty small icon="search-x" title={t('No test fits')} text={t('Try another word, folder or result.')} />}
        {shown.length > limit && (
          <Btn small onClick={() => setLimit(limit + PART)}>
            {t('Show {n} more', { n: num(shown.length - limit) })}
          </Btn>
        )}
        {e && dir !== OLD && <QuickTest p={p} folder={dir || ''} load={load} />}
      </section>
      {on.length > 0 && <Several p={p} lib={lib} nums={on} dirs={dirs} old={dir === OLD} load={load} clear={() => setPicked([])} />}
    </div>
  );
}
/** One line under the list: a name and Enter, then the next name. */
function QuickTest({ p, folder, load }) {
  const [v, set] = useState(''),
    [busy, setBusy] = useState(false),
    box = useRef();
  const add = async () => {
    if (!v.trim() || busy) return;
    setBusy(true);
    const r = await attempt(() => api.post(`/projects/${p.id}/tests`, { name: v, folder }));
    if (r) {
      set('');
      await load();
      toast(t('{key} was written', { key: `T${r.num}` }), { link: { href: `#${linkTo(p, r.num)}`, label: t('Add its steps') } });
    }
    setBusy(false);
    setTimeout(() => box.current?.focus(), 0);
  };
  return (
    <form
      class="tquick"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <Icon n="plus" s={16} />
      <input
        ref={box}
        value={v}
        disabled={busy}
        maxLength={200}
        dir="auto"
        onInput={(e) => set(e.currentTarget.value)}
        placeholder={t('Name of a new test, then Enter')}
        aria-label={t('Name of a new test, then Enter')}
      />
    </form>
  );
}
/** What can be done with the chosen tests together. */
function Several({ p, lib, nums, dirs, old, load, clear }) {
  const act = async (body, said, keep) => {
      if (!(await many(p, { nums, ...body }, said))) return;
      if (!keep) clear();
      load();
    },
    L = ({ icon, label, children }) => (
      <Drop
        button={(b) => (
          <Btn small kind="quiet" icon={icon} {...b}>
            {label}
          </Btn>
        )}
      >
        {children}
      </Drop>
    ),
    said = plural(nums.length, 'test', 'tests');
  return (
    <div class="bulkbar" role="toolbar" aria-label={t('Change the selected tests')}>
      <b>{t('{n} selected', { n: nums.length })}</b>
      {!old && (
        <>
          <Btn small kind="quiet" icon="play" onClick={() => startRound(p, lib, { tests: nums })}>
            {t('Start a round')}
          </Btn>
          <L icon="folder-input" label={t('Folder')}>
            {(c) => (
              <PickList
                options={[{ id: '', label: t('In no folder') }, ...dirs.map((d) => ({ id: d, label: nice(d) }))]}
                close={c}
                create={(x) => act({ folder: x }, t('{n} moved', { n: said }))}
                onChange={(x) => act({ folder: x }, t('{n} moved', { n: said }))}
              />
            )}
          </L>
          <L icon="chevrons-up" label={t('Priority')}>
            {(c) => <PickList options={priOpts()} close={c} onChange={(x) => act({ priority: x }, null, true)} />}
          </L>
          <FindItem
            only={(i) => i.projectId === p.id}
            onPick={(i) => act({ item: i.key }, t('{n} cover {key} now', { n: said, key: i.key }), true)}
            button={(b) => (
              <Btn small kind="quiet" icon="link" {...b}>
                {t('Covers an item')}
              </Btn>
            )}
          />
        </>
      )}
      <Btn
        small
        kind="quiet"
        icon={old ? 'archive-restore' : 'archive'}
        onClick={() => act({ archived: !old }, old ? t('{n} are back', { n: said }) : t('{n} archived', { n: said }))}
      >
        {old ? t('Bring back') : t('Archive')}
      </Btn>
      {p.can.remove && (
        <Btn
          small
          kind="quiet bad"
          icon="trash-2"
          onClick={async () => {
            if (
              await confirm(
                t('Delete {n}?', { n: said }),
                t('Their results in every round go with them. This cannot be undone. Archiving hides them and keeps everything.'),
                t('Delete'),
                { bad: true },
              )
            )
              act({ remove: true });
          }}
        >
          {t('Delete')}
        </Btn>
      )}
      <Ib n="x" s={16} label={t('Clear the selection')} onClick={clear} />
    </div>
  );
}

// ---- the steps of a test, written like a small sheet
let nth = 0;
const line = (s = {}) => ({ id: ++nth, do: '', see: '', ...s });
const filled = (l) => l.map((x) => ({ do: x.do.trim(), see: x.see.trim() })).filter((x) => x.do || x.see);
/** Enter goes to the next field and adds a step after the last. Cells of a sheet can be pasted. onChange gets the steps that have text. */
export function Steps({ value, onChange }) {
  const box = useRef(),
    [rows, set] = useState(() => [...value.map(line), line()]),
    said = useRef(JSON.stringify(value));
  useEffect(() => {
    const s = JSON.stringify(value); // changed by someone else, while nobody writes here
    if (s === said.current || box.current?.contains(document.activeElement)) return;
    said.current = s;
    set([...value.map(line), line()]);
  }, [value]);
  const put = (l) => {
    const z = l.at(-1),
      next = !z || z.do || z.see ? [...l, line()] : l;
    set(next);
    const out = filled(next);
    said.current = JSON.stringify(out);
    onChange(out);
  };
  const cell = (n, k) => setTimeout(() => box.current?.querySelector(`[data-cell="${n}${k}"]`)?.focus(), 0);
  const move = (n, d) => {
    const to = n + d;
    if (to < 0 || to >= rows.length - 1 || n === rows.length - 1) return;
    const l = [...rows];
    l.splice(to, 0, ...l.splice(n, 1));
    put(l);
    cell(to, 'do');
  };
  const keys = (e, n, k) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (k === 'do') cell(n, 'see');
      else cell(Math.min(n + 1, rows.length - 1), 'do');
    } else if (e.key === 'Backspace' && !rows[n].do && !rows[n].see && n > 0) {
      e.preventDefault();
      if (n < rows.length - 1) put(rows.filter((_, x) => x !== n));
      cell(n - 1, 'see');
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(n, e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const paste = (e, n) => {
    const l = stepsFrom(e.clipboardData.getData('text/plain'));
    if (!l) return;
    e.preventDefault();
    const empty = !rows[n].do && !rows[n].see;
    put([...rows.slice(0, empty ? n : n + 1), ...l.map(line), ...rows.slice(n + 1)]);
  };
  return (
    <div class="tstepsheet" ref={box} role="table" aria-label={t('Steps')}>
      <div class="tshead" role="row">
        <span role="columnheader" aria-label={t('Step')} />
        <b role="columnheader">{t('What to do')}</b>
        <b role="columnheader">{t('What should happen')}</b>
        <span role="columnheader" aria-label={t('More actions')} />
      </div>
      {rows.map((x, n) => {
        const end = n === rows.length - 1;
        return (
          <div class={cx('tsrow', end && 'end')} role="row" key={x.id}>
            <span class="tsn" role="cell">
              {n + 1}
            </span>
            {['do', 'see'].map((k) => (
              <span role="cell" key={k}>
                <Area
                  rows={1}
                  dir="auto"
                  data-cell={`${n}${k}`}
                  value={x[k]}
                  maxLength={2000}
                  aria-label={`${k === 'do' ? t('What to do') : t('What should happen')} ${n + 1}`}
                  placeholder={end ? (k === 'do' ? t('Open the page, press the button…') : t('What the person sees')) : undefined}
                  onInput={(v) => put(rows.map((y, m) => (m === n ? { ...y, [k]: v } : y)))}
                  onKeyDown={(e) => keys(e, n, k)}
                  onPaste={(e) => paste(e, n)}
                />
              </span>
            ))}
            <span role="cell" class="tsend">
              {!end && (
                <Menu
                  align="end"
                  button={(b) => <Ib n="ellipsis" s={16} label={t('More for step {n}', { n: n + 1 })} {...b} />}
                  items={[
                    { icon: 'arrow-up', label: t('Move up'), hint: 'Alt ↑', off: n === 0, onClick: () => move(n, -1) },
                    { icon: 'arrow-down', label: t('Move down'), hint: 'Alt ↓', off: n >= rows.length - 2, onClick: () => move(n, 1) },
                    {
                      icon: 'plus',
                      label: t('Add a step under it'),
                      onClick: () => {
                        set([...rows.slice(0, n + 1), line(), ...rows.slice(n + 1)]);
                        cell(n + 1, 'do');
                      },
                    },
                    { icon: 'trash-2', label: t('Remove'), bad: true, onClick: () => put(rows.filter((_, y) => y !== n)) },
                  ]}
                />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
/** The steps as they are read, for people who may not change them and inside a round. */
export const StepsRead = ({ steps }) =>
  steps.length ? (
    <ol class="tread">
      {steps.map((x, n) => (
        <li key={n}>
          <span dir="auto">{x.do}</span>
          {x.see && (
            <small dir="auto">
              <Icon n="corner-down-right" s={14} />
              {x.see}
            </small>
          )}
        </li>
      ))}
    </ol>
  ) : (
    <p class="mut">{t('No steps yet')}</p>
  );
const folderOpts = (lib, now) =>
  uniq([...foldersOf(lib?.tests || []), ...(now ? [now] : [])]).map((d) => ({ id: d, label: nice(d), node: <Icon n="folder" s={16} /> }));
const FolderPick = ({ p, value, onChange, ...rest }) => {
  const [lib] = useLibrary(p);
  return (
    <Pick
      search
      value={value || null}
      options={() => folderOpts(lib, value)}
      placeholder={t('No folder')}
      create={(x) => onChange(x)}
      clear={t('No folder')}
      onChange={(x) => onChange(x || '')}
      {...rest}
    />
  );
};
/** The items a test covers, with a way to add and take off. */
function CoverList({ p, ids, onChange, e }) {
  const l = use(() => ids.map((id) => S.items.get(id)).filter(Boolean));
  return (
    <div class="tcovers">
      {l.map((i) => (
        <Line
          key={i.id}
          i={i}
          face={false}
          status={false}
          last={
            e && (
              <Ib
                n="x"
                s={15}
                label={t('Remove {key}', { key: i.key })}
                onClick={(x) => (x.stopPropagation(), onChange(ids.filter((y) => y !== i.id)))}
              />
            )
          }
        />
      ))}
      {e && (
        <FindItem
          skip={ids}
          many
          only={(i) => i.projectId === p.id}
          onPick={(i) => onChange([...ids, i.id])}
          button={(b) => (
            <Btn small icon="plus" {...b}>
              {t('Add an item')}
            </Btn>
          )}
        />
      )}
      {!e && !l.length && <p class="mut">{t('No item')}</p>}
    </div>
  );
}

// ---- writing a new test
export const writeTest = (p, from = {}) => show((done) => <Write p={p} from={from} done={done} />);
function Write({ p, from, done }) {
  const blank = { name: '', folder: '', priority: 3, ready: '', steps: [], items: [], ...from },
    [v, set] = useState(blank),
    [n, setN] = useState(0), // how many were written, to begin with an empty sheet each time
    [again, setAgain] = useState(false),
    [busy, setBusy] = useState(false),
    put = (x) => set((o) => ({ ...o, ...x }));
  const send = async () => {
    if (!v.name.trim()) return toast(t('Give it a name first.'), { bad: true });
    setBusy(true);
    const r = await attempt(() => api.post(`/projects/${p.id}/tests`, v));
    setBusy(false);
    if (!r) return undefined;
    toast(t('{key} was written', { key: `T${r.num}` }), { link: { href: `#${linkTo(p, r.num)}`, label: t('Open@do') } });
    if (!again) return done(r.num);
    set((o) => ({ ...blank, name: '', steps: [], ready: '', folder: o.folder, priority: o.priority, items: o.items }));
    setN(n + 1);
    return undefined;
  };
  /** Closing it with something written in it asks first: Escape and the Back button close it too. */
  const leave = async () => {
    const wrote = v.name.trim() || v.ready.trim() || v.steps.length;
    if (!wrote || (await confirm(t('Leave without saving?'), t('What you wrote in this test is lost.'), t('Leave'), { bad: true })))
      done(n || null);
  };
  return (
    <Dialog
      title={t('New test')}
      width={820}
      class="twrite"
      onClose={leave}
      foot={
        <>
          <Check on={again} onChange={setAgain} label={t('Write another')} />
          <span class="sp" />
          <Btn onClick={leave}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} onClick={send}>
            {t('Create')}
          </Btn>
        </>
      }
    >
      <div
        key={n}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            send();
          }
        }}
      >
        <Row label={t('What it checks')} need>
          <Input
            autofocus
            value={v.name}
            maxLength={200}
            onInput={(x) => put({ name: x })}
            dir="auto"
            placeholder={t('For example: pay with a saved card')}
          />
        </Row>
        <div class="two">
          <Row label={t('Folder')}>
            <FolderPick p={p} value={v.folder} onChange={(x) => put({ folder: x })} />
          </Row>
          <Row label={t('Priority')}>
            <Pick value={v.priority} options={priOpts()} onChange={(x) => put({ priority: x })} />
          </Row>
        </div>
        <Row label={t('Before you start')}>
          <Area rows={1} value={v.ready} onInput={(x) => put({ ready: x })} dir="auto" placeholder={t('An account, a phone, some data')} />
        </Row>
        <Row label={t('Steps')} id="tsteps">
          <Steps value={v.steps} onChange={(x) => put({ steps: x })} />
        </Row>
        <Row label={t('Which items it checks')} id="tcovers">
          <CoverList p={p} ids={v.items} e onChange={(x) => put({ items: x })} />
        </Row>
      </div>
    </Dialog>
  );
}

// ---- one test
export const showTest = (p, n) => show((done) => <TestDialog p={p} num={n} close={() => done()} over />);
function TestDialog({ p, num: n, close, over }) {
  const [now, setNow] = useState(n),
    url = `/projects/${p.id}/tests/${now}`,
    [got, err, load] = useGet(url),
    [d, set] = useState(null),
    [lib, , again] = useLibrary(p),
    wait = useRef({}),
    out = useRef();
  useTestNews(p.id, load);
  useEffect(() => {
    if (got) set(got);
  }, [got]);
  const put = async (b) => {
    const body = { ...wait.current.body, ...b };
    clearTimeout(wait.current.tm);
    wait.current = {};
    set((o) => o && { ...o, ...body });
    const r = await attempt(() => api.patch(url, body));
    if (r) set(r);
    else load();
    again();
    return r;
  };
  /** The steps are saved a moment after the last letter, and at once when the test is left. */
  out.current = () => wait.current.body && put({});
  const later = (body) => {
    clearTimeout(wait.current.tm);
    wait.current = { body, tm: setTimeout(() => out.current(), 900) };
  };
  useEffect(() => () => out.current(), []);
  const leave = () => {
    out.current();
    close();
  };
  const order = (lib?.tests || []).filter((x) => !x.archivedAt).sort(inOrder),
    at = order.findIndex((x) => x.num === now),
    step = (k) => {
      out.current();
      const x = order[at + k];
      if (!x) return;
      if (over) {
        set(null);
        setNow(x.num);
      } else go(linkTo(p, x.num), true);
    };
  const e = p.can.edit && d && !d.archivedAt;
  return (
    <Dialog plain page={!over} width={1080} class="itemdlg testdlg" label={d ? `T${now} ${d.name}` : `T${now}`} onClose={leave}>
      {err ? (
        <Oops e={err} again={load} />
      ) : !d ? (
        <div class="itemwait">
          <b class="mut">{`T${now}`}</b>
          <Bones n={8} h={24} />
        </div>
      ) : (
        <div class="item">
          <header class="itemtop">
            <nav class="crumbs" aria-label={t('Where it is')}>
              <span>
                <Icon n="flask-conical" s={17} />
                {e ? (
                  <FolderPick p={p} plain small value={d.folder} onChange={(x) => put({ folder: x })} label={t('Folder')} />
                ) : (
                  <span class="cut" dir="auto">
                    {d.folder ? nice(d.folder) : t('No folder')}
                  </span>
                )}
              </span>
              <span>
                <i>/</i>
                <b class="key">{`T${now}`}</b>
              </span>
            </nav>
            <span class="sp" />
            <Result r={d.last} />
            {order.length > 1 && at >= 0 && (
              <span class="nophone tsteps_">
                <Ib n="chevron-up" s={17} label={t('Previous test')} disabled={at === 0} onClick={() => step(-1)} />
                <Ib n="chevron-down" s={17} label={t('Next test')} disabled={at === order.length - 1} onClick={() => step(1)} />
              </span>
            )}
            <Menu
              align="end"
              button={(b) => <Ib n="ellipsis" label={t('More')} {...b} />}
              items={[
                {
                  icon: 'link',
                  label: t('Copy link'),
                  onClick: () => copy(`${site()}/#${linkTo(p, now)}`).then(() => toast(t('Link copied'))),
                },
                p.can.edit && {
                  icon: 'copy',
                  label: t('Make a copy'),
                  onClick: () => {
                    out.current();
                    writeTest(p, { ...pickOf(d), name: t('{name}, copy', { name: d.name }) }).then((x) => x && again());
                  },
                },
                e && { icon: 'play', label: t('Start a round with it'), onClick: () => startRound(p, lib, { tests: [now] }) },
                p.can.edit && '-',
                p.can.edit && {
                  icon: d.archivedAt ? 'archive-restore' : 'archive',
                  label: d.archivedAt ? t('Bring it back') : t('Archive'),
                  onClick: () => put({ archived: !d.archivedAt }),
                },
                p.can.remove && {
                  icon: 'trash-2',
                  label: t('Delete'),
                  bad: true,
                  onClick: async () => {
                    if (
                      !(await confirm(
                        t('Delete {name}?', { name: d.name }),
                        t('Its results in every round go with it. This cannot be undone. Archiving hides it and keeps everything.'),
                        t('Delete'),
                        { bad: true },
                      ))
                    )
                      return;
                    wait.current = {};
                    if (await attempt(() => api.del(url), t('{name} was deleted', { name: d.name }))) {
                      again();
                      close();
                    }
                  },
                },
              ]}
            />
            <Ib n="x" s={19} label={t('Close')} onClick={leave} />
          </header>
          {d.archivedAt && (
            <Note
              icon="archive"
              end={
                p.can.edit && (
                  <button type="button" class="link" onClick={() => put({ archived: false })}>
                    {t('Bring it back')}
                  </button>
                )
              }
            >
              {t('This test is archived. New rounds leave it out.')}
            </Note>
          )}
          <div class="itemin">
            <div class="itemmain">
              <h1 class="itemname" dir="auto">
                <Inline value={d.name} long disabled={!e} label={t('What it checks')} onSave={(x) => x && put({ name: x })} />
              </h1>
              {(e || d.ready) && (
                <section class="isec">
                  <header>
                    <h3>{t('Before you start')}</h3>
                  </header>
                  <div class="tready" dir="auto">
                    <Inline
                      value={d.ready}
                      long
                      disabled={!e}
                      label={t('Before you start')}
                      placeholder={t('An account, a phone, some data')}
                      onSave={(x) => put({ ready: x })}
                    />
                  </div>
                </section>
              )}
              <section class="isec">
                <header>
                  <h3>{t('Steps')}</h3>
                </header>
                {e ? <Steps key={now} value={d.steps} onChange={(x) => later({ steps: x })} /> : <StepsRead steps={d.steps} />}
              </section>
              <Past p={p} d={d} />
            </div>
            <aside class="itemside tside">
              <section>
                <h4>{t('Which items it checks')}</h4>
                <CoverList p={p} ids={d.items} e={e} onChange={(x) => put({ items: x })} />
              </section>
              <dl>
                <dt>{t('Priority')}</dt>
                <dd>
                  {e ? (
                    <Pick plain small value={d.priority} options={priOpts()} onChange={(x) => put({ priority: x })} label={t('Priority')} />
                  ) : (
                    <Pri p={d.priority} name />
                  )}
                </dd>
                <dt>{t('Written by')}</dt>
                <dd>
                  <Person id={d.createdBy} none={t('Someone')} />
                </dd>
                <dt>{t('Changed')}</dt>
                <dd class="mut" data-tip={fmtFull(d.updatedAt)}>
                  {ago(d.updatedAt)}
                </dd>
              </dl>
            </aside>
          </div>
        </div>
      )}
    </Dialog>
  );
}
const pickOf = ({ name, folder, ready, steps, priority, items }) => ({ name, folder, ready, steps, priority, items });
/** What came out each time it was tried. */
function Past({ p, d }) {
  if (!d.runs.length) return null;
  return (
    <section class="isec">
      <header>
        <h3>
          {t('Results')}
          <small>{num(d.runs.length)}</small>
        </h3>
      </header>
      <ul class="tpast">
        {d.runs.map((r) => (
          <li key={r.roundId}>
            <Result r={r.result} />
            <div>
              <a href={`#/p/${p.key}/tests/rounds/${r.roundId}?test=${d.num}`}>{r.round}</a>
              <small class="mut">{dots(r.place, ago(r.at))}</small>
              {r.note && <p dir="auto">{r.note}</p>}
              {r.bugs.map((i) => (
                <Line key={i.id} i={i} face={false} />
              ))}
            </div>
            <Person id={r.byId} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- bringing tests from a sheet
export const bringTests = (p, load) => show((done) => <Bring p={p} done={(x) => (done(x), x && load?.())} />);
function Bring({ p, done }) {
  const [text, setText] = useState(''),
    [file, setFile] = useState(null),
    [busy, setBusy] = useState(false),
    [folder, setFolder] = useState('');
  const list = useMemo(() => {
      const l = file ? testsOf(parseCsv(file.text)) : text.trim() ? testsFrom(text) : [];
      return l.map((x) => ({ ...x, folder: [folder, x.folder].filter(Boolean).join('/') }));
    }, [text, file, folder]),
    steps = list.reduce((n, x) => n + x.steps.length, 0),
    prios = list.filter((x) => x.priority).length;
  const read = async (f) => {
    if (f) setFile({ name: f.name, text: await f.text() });
  };
  return (
    <Dialog
      title={t('Bring tests from a sheet')}
      width={760}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn
            kind="hot"
            busy={busy}
            disabled={!list.length}
            onClick={async () => {
              setBusy(true);
              const r = await attempt(() => api.post(`/projects/${p.id}/tests/bring`, { tests: list }));
              setBusy(false);
              if (r) {
                toast(t('{n} came in', { n: plural(r.n, 'test', 'tests') }));
                done(r.n);
              }
            }}
          >
            {list.length ? t('Add {n}', { n: plural(list.length, 'test', 'tests') }) : t('Add')}
          </Btn>
        </>
      }
    >
      <p class="say">
        {t(
          'Copy the cells in Google Sheets or Excel and paste them here. The columns are the name, the folder, what to do, and what should happen. A row without a name is one more step of the test above it.',
        )}
      </p>
      {file ? (
        <Note
          icon="file-spreadsheet"
          end={
            <button type="button" class="link" onClick={() => setFile(null)}>
              {t('Remove')}
            </button>
          }
        >
          {file.name}
        </Note>
      ) : (
        <Area
          autofocus
          rows={7}
          max={260}
          class="tpaste"
          value={text}
          onInput={setText}
          aria-label={t('Rows of the sheet')}
          placeholder={[
            [t('Pay for a visit'), t('Payments'), t('Open the visit and press pay'), t('The amount is right')],
            ['', '', t('Pay with a test card'), t('The visit is paid')],
          ]
            .map((r) => r.join('\t'))
            .join('\n')}
        />
      )}
      <div class="flex tbring">
        {!file && (
          <Btn small icon="upload" onClick={async () => read((await chooseFiles('.csv,.tsv,.txt,text/csv', false))[0])}>
            {t('Choose a CSV file')}
          </Btn>
        )}
        <span class="sp" />
        <span class="mut">{t('Put them in')}</span>
        <FolderPick p={p} small value={folder} onChange={setFolder} label={t('Folder')} />
      </div>
      {list.length > 0 && (
        <div class="tpreview">
          <b>
            {dots(
              plural(list.length, 'test', 'tests'),
              plural(steps, 'step', 'steps'),
              prios > 0 && t('{n} with a priority', { n: num(prios) }),
            )}
          </b>
          <ul>
            {list.slice(0, 30).map((x, n) => (
              <li key={n}>
                <span class="cut" dir="auto">
                  {x.name}
                </span>
                <small class="mut cut" dir="auto">
                  {x.folder ? nice(x.folder) : ''}
                </small>
                <small class="mut">{plural(x.steps.length, 'step', 'steps')}</small>
              </li>
            ))}
          </ul>
          {list.length > 30 && <small class="mut">{t('And {n} more', { n: num(list.length - 30) })}</small>}
        </div>
      )}
    </Dialog>
  );
}

// ---- which items have tests
const STATES = [
  ['none', T('Without a test')],
  ['fail', T('A test failed')],
  ['wait', T('Waiting for a result')],
  ['pass', T('Every test passed')],
];
const stateOf = (i) => (!i.tests ? 'none' : i.tests.fail ? 'fail' : i.tests.pass === i.tests.n ? 'pass' : 'wait');
function Coverage({ p, lib, load }) {
  const { items } = useProjectItems(p.id),
    sprints = p.sprints.filter((s) => s.state !== 'closed'),
    releases = p.releases.filter((r) => r.status === 'open').sort((a, b) => (a.date || '9').localeCompare(b.date || '9')),
    first = sprints.find((s) => s.state === 'active'),
    [where, setWhere] = useState(first ? `s${first.id}` : releases[0] ? `r${releases[0].id}` : ''),
    [types, setTypes] = useLocal(`cover.${p.id}`, []);
  const l = items.filter(
    (i) =>
      ty(i.typeId)?.level === 0 &&
      (!types.length || types.includes(i.typeId)) &&
      (where === ''
        ? cat(i) !== 'done'
        : where[0] === 's'
          ? i.sprintId === Number(where.slice(1))
          : i.releases.includes(Number(where.slice(1)))),
  );
  const by = grouped(l, stateOf),
    n = (k) => by.get(k)?.length || 0,
    pct = l.length ? Math.round(((l.length - n('none')) / l.length) * 100) : 0;
  const testsOf_ = (i) => lib.tests.filter((x) => !x.archivedAt && [...x.items, ...x.bugs].includes(i.id));
  return (
    <div class="tcov">
      <div class="tbar">
        <Pick
          small
          value={where}
          onChange={setWhere}
          label={t('Which items')}
          options={[
            ...sprints.map((s) => ({
              id: `s${s.id}`,
              label: s.name,
              hint: s.state === 'active' ? t('Running') : undefined,
              node: <Icon n="repeat" s={16} />,
            })),
            ...releases.map((r) => ({ id: `r${r.id}`, label: t('Release {name}', { name: r.name }), node: <Icon n="package" s={16} /> })),
            { id: '', label: t('All open items'), node: <Icon n="list" s={16} /> },
          ]}
        />
        <Pick small multi clear value={types} options={typeOpts(p, 0)} onChange={setTypes} label={t('Type')} placeholder={t('All types')} />
      </div>
      <div class="stats">
        <Stat
          label={t('Have a test')}
          value={`${num(pct)}%`}
          note={t('{n} of {max}', { n: num(l.length - n('none')), max: plural(l.length, 'item', 'items') })}
        />
        {STATES.slice(1).map(([k, name]) => (
          <Stat key={k} label={t(name)} value={num(n(k))} tone={k === 'fail' && n(k) ? 'bad' : undefined} />
        ))}
      </div>
      {!l.length && <Empty small icon="search-x" title={t('No items here')} text={t('Choose another sprint, release or type.')} />}
      {STATES.filter(([k]) => n(k)).map(([k, name]) => (
        <div class="tgroup" key={k}>
          <header>
            <h3>{t(name)}</h3>
            <small class="mut">{num(n(k))}</small>
          </header>
          <div class="trows">
            {by
              .get(k)
              .sort((a, b) => a.priority - b.priority || a.rank - b.rank)
              .map((i) => (
                <div class="tcrow" key={i.id}>
                  <Line i={i} face={false} />
                  <div class="tcnames">
                    {testsOf_(i).map((x) => (
                      <a key={x.num} href={`#${linkTo(p, x.num)}`}>
                        <Result r={x.last} sign s={16} />
                        <span class="cut" dir="auto">
                          {x.name}
                        </span>
                      </a>
                    ))}
                    {p.can.edit && k === 'none' && (
                      <Btn small icon="plus" onClick={() => testFor(p, i).then((x) => x && load())}>
                        {t('Write a test')}
                      </Btn>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- a test for an item
const WANTED = /should|expect|accept|يجب|المتوقع|القبول|يحدث/i;
/** Steps out of what an item says: the numbered list is what to do, and the boxes are what should be true at the end. */
export function stepsOfItem(html) {
  const d = new DOMParser().parseFromString(html || '', 'text/html'),
    say = (e) => e.textContent.replace(/\s+/g, ' ').trim(),
    out = [...(d.querySelector('ol')?.children || [])].map((li) => ({ do: say(li), see: '' })),
    head = [...d.querySelectorAll('h1,h2,h3,h4')].find((h) => WANTED.test(h.textContent)),
    after = head?.nextElementSibling;
  if (out.length && after?.tagName === 'P') out[out.length - 1].see = say(after);
  for (const li of d.querySelectorAll('ul[data-type=taskList] li')) out.push({ do: '', see: say(li) });
  return out.filter((x) => x.do || x.see);
}
/** Opens a new test that covers this item, with its steps read from the description. */
export async function testFor(p, i) {
  const x = await api.get(`/items/${i.key}`).catch(() => null);
  return writeTest(p, { name: i.summary, items: [i.id], priority: i.priority, steps: stepsOfItem(x?.description) });
}
