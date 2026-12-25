// How an item looks and how it is changed, wherever it appears.
import { useState } from 'preact/hooks';
import {
  PRI,
  S,
  T,
  api,
  attempt,
  bump,
  cat,
  commas,
  component,
  cx,
  dots,
  field,
  fmtDay,
  fmtMin,
  go,
  isDone,
  itemUrl,
  norm,
  noun,
  num,
  oops,
  openItem,
  plural,
  project,
  projects,
  putItems,
  release,
  sprint,
  st,
  t,
  team,
  toast,
  today,
  ty,
  uniq,
  use,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Btn,
  Check,
  DatePick,
  Dialog,
  Drop,
  Icon,
  Input,
  Menu,
  Note,
  Pick,
  PickList,
  Pill,
  Row,
  confirm,
  copy,
  hue,
  prompt,
  show,
  square,
  tint,
  userOpt,
  Pop,
} from './ui.jsx';

// ---- looks
export const TypeIcon = ({ id, x = ty(id), s = 17, tip = true }) =>
  x ? (
    <span class="ty" style={{ '--c': x.color, width: s, height: s }} data-tip={tip ? x.name : undefined}>
      <Icon n={x.icon} s={Math.round(s * 0.68)} w={2.5} />
    </span>
  ) : null;
export const PICON = [
  ['chevrons-up', 'var(--p1)'],
  ['chevron-up', 'var(--p2)'],
  ['equal', 'var(--p3)'],
  ['chevron-down', 'var(--p4)'],
  ['chevrons-down', 'var(--p5)'],
];
export const Pri = ({ p, s = 16, name }) => {
  const x = PICON[p - 1];
  if (!x) return null;
  return (
    <span class="pri" data-tip={name ? undefined : `${t('Priority')}: ${t(PRI[p - 1])}`}>
      <Icon n={x[0]} s={s} w={2.4} color={x[1]} />
      {name && <span>{t(PRI[p - 1])}</span>}
    </span>
  );
};
export const Status = ({ id, x = st(id) }) =>
  x ? (
    <span class={cx('pill', x.cat)}>
      <span class="cut" dir="auto">
        {x.name}
      </span>
    </span>
  ) : null;
export const Square = ({ p, s = 22 }) =>
  p ? (
    <span
      class="sq"
      style={{
        width: s,
        height: s,
        fontSize: s * 0.54,
        '--c': square(p.color),
        '--bg': tint(p.color)[0],
        '--fg': tint(p.color)[1],
        borderRadius: Math.max(5, s * 0.22),
      }}
    >
      {p.icon ? <Icon n={p.icon} s={Math.round(s * 0.6)} w={2} /> : [...p.name.trim()][0]?.toUpperCase()}
    </span>
  ) : null;
export const TeamDot = ({ x, s = 22 }) =>
  x ? (
    <span
      class="sq"
      style={{
        width: s,
        height: s,
        fontSize: s * 0.5,
        '--c': hue(x.color),
        '--bg': tint(x.color)[0],
        '--fg': tint(x.color)[1],
        borderRadius: Math.max(5, s * 0.25),
      }}
    >
      {[...x.name][0]?.toUpperCase()}
    </span>
  ) : null;
export const Points = ({ n }) =>
  n == null ? null : (
    <span class="pts" data-tip={t('Estimate')}>
      {num(n)}
    </span>
  );
/** Points or hours, as the project counts them. */
export const unitOf = (p) => (p?.estimate === 'time' ? 'time' : p?.estimate === 'count' ? 'count' : 'points');
export const sizeOf = (i, u) => (u === 'time' ? i.estimate || 0 : u === 'count' ? 1 : i.points || 0);
export const noSize = (i, u) => (u === 'time' ? i.estimate : i.points) == null;
export const fmtSizeOf = (n, u) => (u === 'time' ? fmtMin(n) : num(n));
export const unitName = (u, n) => (u === 'time' ? t('hours') : u === 'count' ? noun(n, 'item', 'items') : noun(n, 'point', 'points'));
export const Key = ({ i, link = true }) =>
  link ? (
    <a
      class={cx('key', isDone(i) && 'x')}
      href={`#/i/${i.key}`}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        openItem(i.key);
      }}
    >
      {i.key}
    </a>
  ) : (
    <span class={cx('key', isDone(i) && 'x')}>{i.key}</span>
  );
export const lateItem = (i) => i.due && !isDone(i) && i.due < today();
export const Due = ({ i }) =>
  i.due ? (
    <span class={cx('due', lateItem(i) && 'late')}>
      <Icon n="calendar" s={14} />
      {fmtDay(i.due)}
    </span>
  ) : null;
export const epicOf = (i) => {
  let x = S.items.get(i.parentId),
    n = 0;
  while (x && n++ < 5) {
    if (ty(x.typeId)?.level > 0) return x;
    x = S.items.get(x.parentId);
  }
  return null;
};
export const Epic = ({ e }) =>
  e ? (
    <span class="epic" style={{ '--c': hue(e.color), '--bg': tint(e.color)[0], '--fg': tint(e.color)[1] }}>
      <i />
      <span class="cut" dir="auto">
        {e.summary}
      </span>
    </span>
  ) : null;
export const PrMark = ({ pr }) => {
  if (!pr) return null;
  const run = pr.checks === 'running',
    bad = pr.checks === 'failed',
    say = `${t('Pull request')} #${pr.num}: ${pr.state === 'merged' ? t('merged') : bad ? t('checks failed') : run ? t('checks running') : pr.state === 'draft' ? t('draft') : pr.state === 'closed' ? t('closed') : pr.checks === 'success' ? t('checks passed') : t('open')}`;
  return (
    <a
      class={cx('pr', pr.state === 'merged' ? 'merged' : bad ? 'bad' : run ? 'run' : pr.checks === 'success' ? 'ok' : '')}
      href={pr.url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      aria-label={say}
      data-tip={say}
    >
      <Icon n={pr.state === 'merged' ? 'git-merge' : pr.state === 'closed' ? 'git-pull-request-closed' : 'git-pull-request'} s={15} />
      <span>#{pr.num}</span>
    </a>
  );
};

// ---- tests by hand
export const RESULTS = {
  pass: [T('Passed@test'), 'circle-check', 'done'],
  fail: [T('Failed@test'), 'circle-x', 'bad'],
  blocked: [T('Blocked@test'), 'circle-pause', 'warn'],
  skip: [T('Skipped@test'), 'circle-minus', 'todo'],
  none: [T('Not run yet'), 'circle-dashed', 'thin'],
};
/** What came out of a test, in words, or only as a sign. */
export const Result = ({ r, sign, s = 18 }) => {
  const [name, icon, tone] = RESULTS[r || 'none'];
  return sign ? (
    <span class={`tres is-${r || 'none'}`} role="img" aria-label={t(name)} data-tip={t(name)}>
      <Icon n={icon} s={s} w={2} />
    </span>
  ) : (
    <Pill tone={tone} icon={icon}>
      {t(name)}
    </Pill>
  );
};
/** How the tests of an item stand: all passed, some failed, or how many passed so far. */
export const TestMark = ({ x }) => {
  if (!x) return null;
  const say = dots(
    plural(x.n, 'test', 'tests'),
    x.pass > 0 && t('{n} passed', { n: x.pass }),
    x.fail > 0 && t('{n} failed', { n: x.fail }),
    x.n > x.pass + x.fail && t('{n} waiting', { n: x.n - x.pass - x.fail }),
  );
  return (
    <span class={cx('tmark', x.fail ? 'is-fail' : x.pass === x.n && 'is-pass')} role="img" aria-label={say} data-tip={say}>
      <Icon n="flask-conical" s={14} />
      {x.fail ? (
        <Icon n="x" s={13} w={2.8} />
      ) : x.pass === x.n ? (
        <Icon n="check" s={13} w={2.8} />
      ) : (
        <bdi dir="ltr">{`${x.pass}/${x.n}`}</bdi>
      )}
    </span>
  );
};

/** How much of the check list in its description is ticked. */
export const BoxMark = ({ x }) => {
  if (!x) return null;
  const say = t('Check list: {done} of {n} ticked', x);
  return (
    <span class={cx('kids', x.done === x.n && 'is-done')} role="img" aria-label={say} data-tip={say}>
      <Icon n="square-check" s={14} />
      <bdi dir="ltr">{`${x.done}/${x.n}`}</bdi>
    </span>
  );
};

// ---- what may be done
export const can = (i, a) => !!S.projects.get(i.projectId)?.can[a];
export const flowFor = (projectId, typeId) => {
  const w = S.projects.get(projectId)?.workflows || [];
  return w.find((x) => x.types.includes(typeId)) || w.find((x) => !x.types.length) || w[0];
};
export function steps(i) {
  const p = S.projects.get(i.projectId),
    f = flowFor(i.projectId, i.typeId);
  if (!p?.can.move || !f) return [];
  const me = S.me;
  const who = (w) =>
    !w ||
    (!w.roles?.length && !w.users?.length && !w.assignee && !w.reporter) ||
    me.role === 'owner' ||
    w.roles?.includes(p.role) ||
    w.users?.includes(me.id) ||
    (w.assignee && i.assigneeId === me.id) ||
    (w.reporter && i.reporterId === me.id);
  const ap = f.doc.statuses.find((s) => s.id === i.statusId)?.approval;
  return f.doc.transitions.filter(
    (x) => (!x.from || x.from.includes(i.statusId)) && x.to !== i.statusId && who(x.rules?.who) && !(ap && ap.yes === x.to),
  );
}

// ---- changing
const hold = (id, patch) => {
  const o = S.items.get(id);
  if (!o) return () => {};
  const was = Object.fromEntries(Object.keys(patch).map((k) => [k, o[k]]));
  S.items.set(id, { ...o, ...patch });
  bump();
  return () => {
    const n = S.items.get(id);
    if (n) {
      S.items.set(id, { ...n, ...was });
      bump();
    }
  };
};
/** Changes an item on screen at once, then on the server. If the server says no, it goes back and says why. */
export async function save(i, patch, { quiet } = {}) {
  const back = hold(i.id, patch.fields ? { ...patch, fields: { ...i.fields, ...patch.fields } } : patch);
  try {
    const n = await api.patch(`/items/${i.key}`, patch);
    putItems([n]);
    return n;
  } catch (e) {
    back();
    if (!quiet) oops(e);
    return null;
  }
}
export async function moveTo(i, to, more = {}) {
  if (to === i.statusId) return i;
  const back = hold(i.id, { statusId: to, statusAt: new Date().toISOString() });
  try {
    const r = await api.post(`/items/${i.key}/move`, { to, ...more });
    if (r.item) putItems([r.item]);
    return r.item || true;
  } catch (e) {
    back();
    if (e.code === 'transition_needs') return show((done) => <Needs i={i} e={e} more={more} done={done} />);
    oops(Object.assign(e, { fieldName: (id) => field(id)?.name }));
    return null;
  }
}
export async function placeItem(i, body, guess = {}) {
  const { before, after, ...rest } = body;
  const back = hold(i.id, { ...rest, ...guess });
  try {
    const r = await api.post(`/items/${i.key}/place`, body);
    if (r.item) putItems([r.item]);
    return r.item;
  } catch (e) {
    back();
    oops(e);
    return null;
  }
}
/** The place between two neighbours, so the list does not jump while the server answers. */
export function rankBetween(a, b) {
  const x = S.items.get(a)?.rank,
    y = S.items.get(b)?.rank;
  return x != null && y != null ? (x + y) / 2 : x != null ? x + 512 : y != null ? y - 512 : 0;
}
export async function bulk(ids, op, said) {
  const r = await attempt(() => api.post('/items/bulk', { ids, ...op }));
  if (!r) return null;
  if (r.ok?.length !== undefined || r.ok) {
    const n = r.ok?.length ?? r.ok;
    if (r.failed?.length)
      toast(
        t('{n} changed. {bad} could not be changed: {keys}', {
          n,
          bad: r.failed.length,
          keys: commas(r.failed.slice(0, 4).map((f) => f.key)),
        }),
        { bad: true },
      );
    else if (said) toast(said(n));
  }
  return r;
}

/** Asks for what the workflow wants before a step, then takes the step. */
function Needs({ i, e, more, done }) {
  const p = project(i.projectId),
    [v, set] = useState({}),
    [busy, setBusy] = useState(false);
  const put = (k, x) => set({ ...v, [k]: x });
  const stuck = {
    children: t('Finish everything under it first.'),
    unblocked: t('Finish what blocks it first: {keys}', { keys: commas(i.blockedBy) }),
    merged: t('Merge its pull request first.'),
    tests: t('Its tests have to pass first. {n} of {max} did.', { n: i.tests?.pass ?? 0, max: i.tests?.n ?? 0 }),
  };
  if (!can(i, 'edit')) stuck.boxes = t('Its check list is not finished: {done} of {n} ticked.', i.boxes || { done: 0, n: 0 });
  const cant = e.need.filter((n) => stuck[n]),
    ask = e.need.filter((n) => !stuck[n]);
  const step = flowFor(i.projectId, i.typeId).doc.transitions.find((x) => x.id === e.transitionId);
  const filled = (n) =>
    n === 'boxes'
      ? v.boxes?.length === e.boxes.length
      : n.startsWith('field:')
        ? v[n] != null && v[n] !== ''
        : v[n] != null && v[n] !== '' && (!Array.isArray(v[n]) || v[n].length);
  const go_ = async () => {
    setBusy(true);
    const f = {},
      x = { transitionId: e.transitionId };
    if (v.assignee) f.assigneeId = v.assignee;
    if (v.points != null) f.points = Number(v.points);
    if (v.time) f.estimate = v.time;
    if (v.due) f.due = v.due;
    if (v.release) f.releases = v.release;
    if (v.component) f.components = v.component;
    if (v.boxes) f.ticks = v.boxes.map((b) => ({ ...b, on: true }));
    if (v.description) f.description = `<p>${v.description.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
    for (const n of ask) if (n.startsWith('field:')) (f.fields ||= {})[n.slice(6)] = v[n];
    if (v.resolution) x.resolution = v.resolution;
    if (v.comment) x.comment = `<p>${v.comment.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;
    try {
      if (v.worklog) await api.post(`/items/${i.key}/work`, { minutes: v.worklog });
      const r = await api.post(`/items/${i.key}/move`, { ...more, ...x, to: e.to, fields: f });
      if (r.item) putItems([r.item]);
      done(r.item || true);
    } catch (er) {
      oops(er);
      setBusy(false);
    }
  };
  const input = (n) => {
    switch (n) {
      case 'assignee':
        return <UserPick value={v[n]} onChange={(x) => put(n, x)} projectId={p.id} />;
      case 'points':
        return <Input type="number" min="0" step="any" value={v[n]} onInput={(x) => put(n, x)} />;
      case 'time':
        return <Input placeholder={fmtMin(720)} value={v[n]} onInput={(x) => put(n, x)} />;
      case 'worklog':
        return <Input placeholder={fmtMin(90)} value={v[n]} onInput={(x) => put(n, x)} />;
      case 'due':
        return <DatePick value={v[n]} onChange={(x) => put(n, x)} />;
      case 'release':
        return <Pick multi value={v[n] || []} options={releaseOpts(p)} onChange={(x) => put(n, x)} />;
      case 'component':
        return (
          <Pick multi value={v[n] || []} options={p.components.map((c) => ({ id: c.id, label: c.name }))} onChange={(x) => put(n, x)} />
        );
      case 'resolution':
        return <Pick value={v[n]} options={RES.map((r) => ({ id: r, label: t(r) }))} onChange={(x) => put(n, x)} />;
      case 'boxes':
        return (
          <div class="openboxes" role="group" aria-label={name(n)}>
            {e.boxes.map((b) => (
              <Check
                key={b.n}
                on={v.boxes?.includes(b)}
                label={<span dir="auto">{b.text || t('Empty line')}</span>}
                onChange={(on) => put('boxes', on ? [...(v.boxes || []), b] : v.boxes.filter((x) => x !== b))}
              />
            ))}
          </div>
        );
      case 'description':
      case 'comment':
        return <Area value={v[n]} onInput={(x) => put(n, x)} />;
      default:
        return <FieldInput f={field(n.slice(6))} value={v[n]} onChange={(x) => put(n, x)} projectId={p.id} />;
    }
  };
  const name = (n) =>
    ({
      assignee: t('Assignee'),
      points: t('Story points'),
      time: t('Time estimate'),
      worklog: t('Time spent'),
      due: t('Due date'),
      release: t('Release'),
      component: t('Component'),
      resolution: t('How it ended'),
      description: t('Description'),
      comment: t('Comment'),
      boxes: t('Still open in its check list'),
    })[n] || field(n.slice(6))?.name;
  return (
    <Dialog
      title={step?.name || st(e.to)?.name}
      onClose={() => done(null)}
      width={480}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          {!cant.length && (
            <Btn kind="hot" busy={busy} disabled={!ask.every(filled)} onClick={go_}>
              {t('Move to {status}', { status: st(e.to)?.name })}
            </Btn>
          )}
        </>
      }
    >
      {cant.length ? (
        <div class="stack">
          {cant.map((n) => (
            <Note key={n} tone="warn">
              {stuck[n]}
            </Note>
          ))}
        </div>
      ) : (
        <>
          <p class="say">{t('{key} needs this before it moves on.', { key: i.key })}</p>
          {ask.map((n) => (
            <Row key={n} label={name(n)}>
              {input(n)}
            </Row>
          ))}
        </>
      )}
    </Dialog>
  );
}

// ---- choosing
export const RES = [T('Done'), T("Won't do"), T('Duplicate'), T('Cannot reproduce')];
export const people = (projectId) => {
  const p = projectId && S.projects.get(projectId);
  const act = [...S.users.values()].filter((u) => u.active);
  if (!p) return act;
  const m = new Map(p.members.map((x) => [x.userId, x.role]));
  return act.filter((u) =>
    u.role === 'guest' ? m.has(u.id) : p.access !== 'private' || m.has(u.id) || u.role === 'owner' || u.role === 'admin',
  );
};
export function userOpts(projectId, none = true) {
  const l = people(projectId).map((u) => userOpt(u.id)),
    me = l.find((x) => x.id === S.me.id);
  const rest = l.filter((x) => x !== me);
  return [...(none ? [userOpt(null)] : []), ...(me ? [{ ...me, hint: t('me') }] : []), ...rest];
}
export const UserPick = ({ value, projectId, none = true, ...p }) => (
  <Pick value={value ?? null} options={() => userOpts(projectId, none)} {...p} />
);
export const priOpts = () => PRI.map((n, k) => ({ id: k + 1, label: t(n), node: <Pri p={k + 1} name={false} /> }));
export const typeOpts = (p, level) =>
  p.types
    .filter((x) => level === undefined || (typeof level === 'function' ? level(x.level) : x.level === level))
    .map((x) => ({ id: x.id, label: x.name, node: <TypeIcon x={x} tip={false} /> }));
export const releaseOpts = (p) =>
  p.releases
    .filter((r) => r.status !== 'archived')
    .map((r) => ({
      id: r.id,
      label: r.name,
      hint: r.status === 'released' ? t('Released') : r.date ? fmtDay(r.date) : undefined,
      node: <Icon n="package" s={16} />,
    }));
export const sprintOpts = (p, closed) => [
  { id: null, label: t('Backlog'), node: <Icon n="list-tree" s={16} /> },
  ...p.sprints
    .filter((s) => closed || s.state !== 'closed')
    .map((s) => ({
      id: s.id,
      label: s.name,
      hint: s.state === 'active' ? t('Running') : s.start ? fmtDay(s.start) : undefined,
      node: <Icon n="repeat" s={16} />,
    })),
];
export const epicOpts = (p) =>
  [...S.items.values()]
    .filter((i) => i.projectId === p.id && ty(i.typeId)?.level > 0 && !i.archivedAt)
    .sort((a, b) => isDone(a) - isDone(b) || a.rank - b.rank)
    .map((i) => ({
      id: i.id,
      label: i.summary,
      hint: i.key,
      node: <i class="dot" style={{ background: hue(i.color) }} />,
      words: `${i.key} ${i.summary}`,
    }));
export const labelOpts = (extra = []) =>
  uniq([...extra, ...[...S.items.values()].flatMap((i) => i.labels)])
    .sort()
    .map((l) => ({ id: l, label: l }));
export const projectOpts = (list = projects()) =>
  list.map((p) => ({ id: p.id, label: p.name, hint: p.key, words: `${p.name} ${p.key}`, node: <Square p={p} s={20} /> }));
/** An input for a field that the team added. */
export function FieldInput({ f, value, onChange, projectId, plain, disabled }) {
  if (!f) return null;
  const p = { value, onChange, plain, disabled, 'aria-label': f.name };
  switch (f.kind) {
    case 'select':
      return <Pick {...p} options={f.options.map((o) => ({ id: o, label: o }))} clear={!f.required} />;
    case 'multi':
      return (
        <Pick
          {...p}
          multi
          value={value || []}
          options={f.options.map((o) => ({ id: o, label: o }))}
          onChange={(x) => onChange(x.length ? x : null)}
        />
      );
    case 'labels':
      return (
        <Pick
          {...p}
          multi
          value={value || []}
          options={labelOpts(value || [])}
          create={(x) => onChange([...(value || []), x])}
          onChange={(x) => onChange(x.length ? x : null)}
        />
      );
    case 'user':
      return <UserPick {...p} projectId={projectId} />;
    case 'date':
      return <DatePick {...p} />;
    case 'yes':
      return (
        <Pick
          {...p}
          value={value ?? null}
          options={[
            { id: null, label: t('None') },
            { id: 1, label: t('Yes') },
            { id: 0, label: t('No') },
          ]}
        />
      );
    case 'long':
      return <SlowInput area {...p} />;
    case 'number':
      return <SlowInput type="number" step="any" {...p} onChange={(x) => onChange(x === '' ? null : Number(x))} />;
    case 'url':
      return <SlowInput type="url" placeholder="https://" {...p} dir="ltr" />;
    default:
      return <SlowInput {...p} />;
  }
}
/** Sends its value when the person leaves it, not on every letter. */
function SlowInput({ value, onChange, area, plain, ...p }) {
  const [v, set] = useState(null),
    done = () => {
      if (v !== null && v !== (value ?? '')) onChange(v);
      set(null);
    };
  const x = { value: v ?? value ?? '', onInput: set, onBlur: done, class: plain && 'quiet', ...p };
  return area ? (
    <Area rows={2} {...x} />
  ) : (
    <Input
      {...x}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
/** The lists behind the status, person and priority buttons. The S, A and P keys open them too, beside the chosen item. */
const LISTS = {
  status({ i, close }) {
    const list = steps(i);
    return (
      <PickList
        options={list.map((s) => {
          const x = st(s.to),
            own = s.name && s.name !== x?.name;
          return {
            id: s.id,
            label: own ? s.name : x?.name,
            bare: !own,
            node: own ? null : <Status id={s.to} />,
            hint: own ? <Status id={s.to} /> : null,
            words: `${s.name} ${x?.name}`,
          };
        })}
        value={null}
        onChange={(id) => {
          const s = list.find((y) => y.id === id);
          moveTo(i, s.to, { transitionId: s.id });
        }}
        close={close}
      />
    );
  },
  assignee: ({ i, close }) => (
    <PickList
      options={userOpts(i.projectId)}
      value={i.assigneeId ?? null}
      onChange={(v) => save(i, { assigneeId: v })}
      close={close}
      search
    />
  ),
  priority: ({ i, close }) => <PickList options={priOpts()} value={i.priority} onChange={(v) => save(i, { priority: v })} close={close} />,
};
const mayPick = {
  status: (i) => steps(i).length > 0,
  assignee: (i) => can(i, 'assign') || can(i, 'edit'),
  priority: (i) => can(i, 'edit'),
};
/** Opens one of the lists beside an element, or does nothing when the person may not change that. */
export function openList(kind, i, el) {
  if (!mayPick[kind](i) || !el) return;
  const r = el.getBoundingClientRect(),
    List = LISTS[kind],
    small = r.height < 44;
  show((done) => (
    <Pop at={{ x: document.dir === 'rtl' ? r.right : r.left, y: small ? r.bottom : r.top + 40 }} onClose={done}>
      <List i={i} close={done} />
    </Pop>
  ));
}
/** The status, as a button that offers the steps the workflow allows. */
export function StatusPick({ i, big }) {
  const x = st(i.statusId),
    List = LISTS.status;
  if (!mayPick.status(i)) return <Status id={i.statusId} />;
  return (
    <Drop
      button={(p) => (
        <button type="button" class={cx('pill act', x?.cat, big && 'big')} aria-label={`${t('Status')}: ${x?.name}`} {...p}>
          <span class="cut" dir="auto">
            {x?.name}
          </span>
          <Icon n="chevron-down" s={13} w={2.4} />
        </button>
      )}
    >
      {(close) => <List i={i} close={close} />}
    </Drop>
  );
}
export const AssigneePick = ({ i, size = 24 }) =>
  mayPick.assignee(i) ? (
    <Drop
      button={(p) => (
        <button type="button" class="facebtn" aria-label={`${t('Assignee')}: ${user(i.assigneeId)?.name || t('Nobody')}`} {...p}>
          <Avatar id={i.assigneeId} size={size} />
        </button>
      )}
    >
      {(close) => <LISTS.assignee i={i} close={close} />}
    </Drop>
  ) : (
    <Avatar id={i.assigneeId} size={size} />
  );
export const PriPick = ({ i, name }) =>
  mayPick.priority(i) ? (
    <Drop
      button={(p) => (
        <button type="button" class="pribtn" aria-label={`${t('Priority')}: ${t(PRI[i.priority - 1])}`} {...p}>
          <Pri p={i.priority} name={name} />
        </button>
      )}
    >
      {(close) => <LISTS.priority i={i} close={close} />}
    </Drop>
  ) : (
    <Pri p={i.priority} name={name} />
  );
export const PointsPick = ({ i }) =>
  can(i, 'edit') ? (
    <Drop
      button={(p) => (
        <button
          type="button"
          class={cx('pts', i.points == null && 'empty')}
          aria-label={`${t('Story points')}: ${i.points ?? t('None')}`}
          data-tip={i.points == null ? t('Add an estimate') : t('Estimate')}
          {...p}
        >
          {i.points == null ? '–' : num(i.points)}
        </button>
      )}
      width={236}
    >
      {(close) => (
        <PointsBox
          value={i.points}
          onPick={(v) => {
            close();
            save(i, { points: v });
          }}
        />
      )}
    </Drop>
  ) : (
    <Points n={i.points} />
  );
export function PointsBox({ value, onPick }) {
  const [v, set] = useState(value ?? '');
  return (
    <div class="ptsbox">
      <div>
        {[0, 0.5, 1, 2, 3, 5, 8, 13, 21].map((n) => (
          <button type="button" key={n} class={cx(n === value && 'on')} onClick={() => onPick(n)}>
            {n}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPick(v === '' ? null : Number(v));
        }}
      >
        <Input
          type="number"
          min="0"
          step="any"
          value={v}
          onInput={set}
          placeholder={t('Another number')}
          aria-label={t('Another number')}
        />
        {value != null && (
          <button type="button" class="link" onClick={() => onPick(null)}>
            {t('Clear')}
          </button>
        )}
      </form>
    </div>
  );
}

// ---- the menu every item has
export function itemMenu(i, { extra = [] } = {}) {
  const p = S.projects.get(i.projectId),
    e = can(i, 'edit'),
    lv = ty(i.typeId)?.level;
  const me = S.me.id;
  return [
    { icon: 'arrow-up-right', label: t('Open@do'), onClick: () => openItem(i.key) },
    { icon: 'external-link', label: t('Open in a new tab'), onClick: () => window.open(`#/i/${i.key}`, '_blank') },
    { icon: 'link', label: t('Copy link'), onClick: () => copy(itemUrl(i.key)).then(() => toast(t('Link copied'))) },
    { icon: 'copy', label: t('Copy key'), hint: i.key, onClick: () => copy(i.key).then(() => toast(t('Key copied'))) },
    '-',
    ...extra,
    can(i, 'assign') &&
      i.assigneeId !== me && { icon: 'user-round-check', label: t('Assign to me'), onClick: () => save(i, { assigneeId: me }) },
    steps(i).length > 0 && {
      icon: 'arrow-right',
      label: t('Change status'),
      sub: steps(i).map((s) => ({
        label: s.name || st(s.to)?.name,
        ...(s.name && s.name !== st(s.to)?.name ? { hint: <Status id={s.to} /> } : { bare: true, pic: <Status id={s.to} /> }),
        onClick: () => moveTo(i, s.to, { transitionId: s.id }),
      })),
    },
    e &&
      lv === 0 &&
      p.kind === 'scrum' && {
        icon: 'repeat',
        label: t('Move to sprint'),
        sub: (close) => (
          <PickList options={sprintOpts(p)} value={i.sprintId ?? null} close={close} onChange={(v) => save(i, { sprintId: v })} />
        ),
      },
    e &&
      lv === 0 && {
        icon: 'zap',
        label: t('Move to epic'),
        sub: (close) => (
          <PickList
            options={[{ id: null, label: t('No epic') }, ...epicOpts(p)]}
            value={i.parentId ?? null}
            close={close}
            onChange={(v) => save(i, { parentId: v })}
          />
        ),
      },
    e && { icon: 'flag', label: i.flagged ? t('Remove flag') : t('Flag as stuck'), onClick: () => save(i, { flagged: !i.flagged }) },
    '-',
    can(i, 'create') && { icon: 'copy-plus', label: t('Clone'), onClick: () => cloneItem(i) },
    can(i, 'create') && {
      icon: 'folder-input',
      label: t('Move to another project'),
      onClick: () => show((done) => <Transfer i={i} done={done} />),
    },
    can(i, 'remove') && { icon: 'archive', label: t('Archive'), onClick: () => archiveItem(i) },
    can(i, 'remove') && { icon: 'trash-2', label: t('Delete'), bad: true, onClick: () => removeItem(i) },
  ];
}
export const ItemMenu = ({ i, button, extra }) => (
  <Menu
    align="end"
    button={
      button ||
      ((p) => (
        <button type="button" class="ib" aria-label={t('More actions')} {...p}>
          <Icon n="ellipsis" s={18} />
        </button>
      ))
    }
    items={() => itemMenu(i, { extra })}
  />
);
export async function cloneItem(i) {
  const s = await prompt(t('Clone {key}', { key: i.key }), {
    value: i.summary,
    yes: t('Clone'),
    text: t('A copy with the same details, and its subtasks if it has any.'),
  });
  if (!s) return;
  const n = await attempt(() => api.post(`/items/${i.key}/clone`, { summary: s, children: true, links: true }));
  if (n) {
    putItems([n]);
    toast(t('{key} was made', { key: n.key }), { link: { href: `#/i/${n.key}`, label: t('Open@do') } });
  }
}
export async function archiveItem(i) {
  const r = await attempt(() => api.post(`/items/${i.key}/archive`, { on: true }));
  if (r) {
    if (r.item) putItems([r.item]);
    toast(t('{key} is archived', { key: i.key }), {
      undo: () => attempt(async () => putItems([(await api.post(`/items/${i.key}/archive`, { on: false })).item])),
    });
    closeIf(i);
  }
}
export async function removeItem(i) {
  const kids = i.kids?.n;
  if (
    !(await confirm(
      t('Delete {key}?', { key: i.key }),
      kids
        ? t('Its comments, files and {n} subtasks go with it. This cannot be undone. Archiving hides it and keeps everything.', { n: kids })
        : t('Its comments and files go with it. This cannot be undone. Archiving hides it and keeps everything.'),
      t('Delete'),
      { bad: true },
    ))
  )
    return;
  if (await attempt(() => api.del(`/items/${i.key}`))) {
    S.items.delete(i.id);
    bump();
    toast(t('{key} is deleted', { key: i.key }));
    closeIf(i);
  }
}
const closeIf = (i) => {
  if (S.route.q.item === i.key) go(S.route.path, true);
  else if (S.route.parts[0] === 'i' && S.route.parts[1] === i.key) go(`/p/${project(i.projectId).key}`, true);
};
function Transfer({ i, done }) {
  const [pid, setP] = useState(null),
    p = pid && S.projects.get(pid),
    same = p?.types.find((x) => x.name === ty(i.typeId).name) || p?.types.find((x) => x.level === ty(i.typeId).level),
    [type, setT] = useState(null),
    typeId = type ?? same?.id;
  const f = p && typeId && flowFor(p.id, typeId),
    sts = f ? f.doc.statuses.map((s) => st(s.id)).filter(Boolean) : [],
    guess = sts.find((s) => s.name === st(i.statusId).name) || sts.find((s) => s.cat === cat(i)) || sts[0],
    [stId, setS] = useState(null);
  return (
    <Dialog
      title={t('Move {key} to another project', { key: i.key })}
      onClose={() => done(null)}
      width={480}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn
            kind="hot"
            disabled={!p}
            onClick={async () => {
              const n = await attempt(() => api.post(`/items/${i.key}/transfer`, { projectId: pid, typeId, statusId: stId ?? guess?.id }));
              if (n) {
                putItems([n]);
                toast(t('It is now {key}', { key: n.key }), { link: { href: `#/i/${n.key}`, label: t('Open@do') } });
                if (S.route.q.item === i.key || S.route.parts[1] === i.key) go(`/i/${n.key}`, true);
                done(true);
              }
            }}
          >
            {t('Move')}
          </Btn>
        </>
      }
    >
      <Row label={t('Project')}>
        <Pick
          value={pid}
          options={projectOpts(projects().filter((x) => x.id !== i.projectId && x.can.create))}
          onChange={(v) => {
            setP(v);
            setT(null);
            setS(null);
          }}
          placeholder={t('Choose a project')}
        />
      </Row>
      {p && (
        <div class="two">
          <Row label={t('Type')}>
            <Pick
              value={typeId}
              options={typeOpts(p, ty(i.typeId).level)}
              onChange={(v) => {
                setT(v);
                setS(null);
              }}
            />
          </Row>
          <Row label={t('Status')}>
            <Pick value={stId ?? guess?.id} options={sts.map((s) => ({ id: s.id, label: s.name }))} onChange={setS} />
          </Row>
        </div>
      )}
      <p class="help">{t('It gets a new key. The old key still opens it. Sprint, components and releases stay behind.')}</p>
    </Dialog>
  );
}

/** One line about an item, for lists in every page. */
export function Line({ i, onClick, end, last, status = true, face = true, project: proj }) {
  const it = use(() => S.items.get(i.id)) || i;
  return (
    <div class="line" onClick={onClick || (() => openItem(it.key))}>
      <TypeIcon id={it.typeId} />
      <Key i={it} />
      <span class="cut sum" dir="auto">
        {it.summary}
      </span>
      {proj && <span class="mut cut nowrap">{S.projects.get(it.projectId)?.name}</span>}
      {end}
      {status && <Status id={it.statusId} />}
      {face && <Avatar id={it.assigneeId} size={22} />}
      {last}
    </div>
  );
}
export const matches = (i, q) => {
  const n = norm(q);
  return !n || norm(`${i.key} ${i.summary} ${i.labels.join(' ')}`).includes(n);
};
export const nameOf = (kind, v) =>
  ({
    status: () => st(v)?.name,
    type: () => ty(v)?.name,
    user: () => user(v)?.name || t('Nobody'),
    sprint: () => sprint(v)?.name || t('Backlog'),
    release: () => release(v)?.name,
    component: () => component(v)?.name,
    team: () => team(v)?.name,
    project: () => S.projects.get(v)?.name,
  })[kind]?.() || '';
