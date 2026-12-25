// The board: columns by status, lanes, limits, and the sprint around it.
import { memo } from 'preact/compat';
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  S,
  api,
  attempt,
  commas,
  cx,
  dayOfIso,
  fmtDay,
  go,
  noun,
  num,
  openItem,
  st,
  t,
  toast,
  today,
  ty,
  use,
  usePref,
  useProjectItems,
  view,
} from './lib.js';
import {
  Area,
  Avatar,
  Bones,
  Btn,
  Dialog,
  Drop,
  Empty,
  Icon,
  Input,
  Menu,
  Note,
  Oops,
  Pick,
  Row,
  DatePick,
  confirm,
  show,
  hue,
} from './ui.jsx';
import {
  AssigneePick,
  Epic,
  ItemMenu,
  Key,
  Points,
  Pri,
  PrMark,
  TypeIcon,
  Due,
  epicOf,
  fmtSizeOf,
  moveTo,
  placeItem,
  rankBetween,
  sizeOf,
  steps,
  unitName,
  unitOf,
  BoxMark,
  TestMark,
} from './bits.jsx';
import { FilterBar, useFilter } from './filter.jsx';
import { BulkBar, clearSel, pickItem, sel, useSel } from './bulk.jsx';
import { QuickAdd } from './create.jsx';
import { drag } from './dnd.js';
import { StandUp, keepRound, newRound, savedRound } from './standup.jsx';
import { Zig, leftOf } from './zig.jsx';
import { addDays, daysBetween } from '../shared/dates.js';

const LANES = () =>
  [
    ['none', t('None')],
    ['assignee', t('Assignee')],
    ['epic', t('Epic')],
    ['priority', t('Priority')],
    ['type', t('Type')],
    ['parent', t('Subtasks')],
  ].map(([id, label]) => ({ id, label }));
const STRIPE = {
  priority: (i) => [null, '#c9372c', '#d9601a', null, '#2f6fd0', '#8a94a6'][i.priority],
  type: (i) => ty(i.typeId)?.color,
  epic: (i) => {
    const e = epicOf(i);
    return e && hue(e.color);
  },
  assignee: (i) => i.assigneeId && hue(S.users.get(i.assigneeId)?.color),
};
const daysIn = (i) => daysBetween(dayOfIso(i.statusAt), today());

export const Card = memo(({ i, show: s, on, stripe, dense, onPointerDown, onPick, small }) => {
  const e = epicOf(i),
    has = (k) => !s?.length || s.includes(k),
    stuck = i.blockedBy.length > 0 || i.flagged,
    p = S.projects.get(i.projectId),
    age = s?.includes('days') && daysIn(i);
  const c = STRIPE[stripe]?.(i);
  const epic = has('epic') && e && e.id !== i.id,
    kids = has('kids') && i.kids && (
      <span class="kids" data-tip={t('{done} of {n} subtasks done', { done: i.kids.done, n: i.kids.n })}>
        <Icon n="list-checks" s={14} />
        {i.kids.done}/{i.kids.n}
      </span>
    ),
    pr =
      has('pr') &&
      (i.pr ? (
        <PrMark pr={i.pr} />
      ) : (
        i.branch && (
          <span class="pr" data-tip={t('Has a branch')}>
            <Icon n="git-branch" s={14} />
          </span>
        )
      )),
    boxes = has('boxes') && i.boxes && <BoxMark x={i.boxes} />,
    tests = has('tests') && i.tests && <TestMark x={i.tests} />;
  return (
    <article
      class={cx('card', on && 'picked', i.flagged && 'flag', dense && 'dense')}
      data-id={i.id}
      tabIndex={0}
      style={c ? { '--stripe': c } : undefined}
      data-stripe={c ? '' : undefined}
      onPointerDown={onPointerDown}
      onClick={(x) => {
        if (x.target.closest('a,button,input')) return;
        if (x.ctrlKey || x.metaKey || x.shiftKey) {
          onPick?.(x);
          return;
        }
        openItem(i.key);
      }}
      onKeyDown={(x) => {
        if (x.key === 'Enter' && x.target === x.currentTarget) openItem(i.key);
      }}
    >
      <p dir="auto">{i.summary}</p>
      <ItemMenu
        i={i}
        button={(b) => (
          <button type="button" class="ib cardmenu" aria-label={t('More actions')} {...b}>
            <Icon n="ellipsis" s={16} />
          </button>
        )}
      />
      {(epic || kids || boxes || pr || tests) && (
        <div class="cardline">
          {epic && (
            <span class="cardepic">
              <Epic e={e} />
            </span>
          )}
          {(kids || boxes || tests || pr) && (
            <span class="cardmarks">
              {kids}
              {boxes}
              {tests}
              {pr}
            </span>
          )}
        </div>
      )}
      {stuck && (
        <div class="block">
          <Icon n={i.blockedBy.length ? 'ban' : 'flag'} s={13} />
          {i.blockedBy.length ? t('Blocked by {key}', { key: commas(i.blockedBy) }) : t('Flagged as stuck')}
        </div>
      )}
      {i.approval && (
        <div class="block ok">
          <Icon n="stamp" s={13} />
          {i.approval.approvers.includes(S.me.id) ? t('Waiting for your approval') : t('Waiting for approval')}
        </div>
      )}
      {has('labels') && s?.length > 0 && i.labels.length > 0 && (
        <div class="chips">
          {i.labels.map((l) => (
            <span class="chip mini" key={l}>
              {l}
            </span>
          ))}
        </div>
      )}
      {!small && ((has('due') && i.due) || age > 0) && (
        <div class="cardmeta">
          {i.due && has('due') && <Due i={i} />}
          {age > 0 && (
            <span class={cx('days', age > 4 && 'old')} data-tip={t('{n} days in {status}', { n: age, status: st(i.statusId)?.name })}>
              {'•'.repeat(Math.min(5, age))}
            </span>
          )}
        </div>
      )}
      <footer>
        <TypeIcon id={i.typeId} />
        <Key i={i} />
        <span class="sp" />
        {has('points') &&
          unitOf(p) !== 'count' &&
          (unitOf(p) === 'time' ? i.estimate != null && <span class="pts">{fmtSizeOf(i.estimate, 'time')}</span> : <Points n={i.points} />)}
        {has('priority') && <Pri p={i.priority} />}
        {has('assignee') && <AssigneePick i={i} />}
      </footer>
    </article>
  );
});

/** What a lane is about, and what a card takes on when it is dropped there. */
function lanesOf(kind, items, p) {
  const by = (key, name, patch, order) => {
    const m = new Map();
    for (const i of items) {
      const k = key(i) ?? 0;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    }
    return [...m]
      .sort(order || ((a, b) => (a[0] === 0) - (b[0] === 0)))
      .map(([k, l]) => ({ k, items: l, head: name(k), patch: patch?.(k) }));
  };
  switch (kind) {
    case 'assignee':
      return by(
        (i) => i.assigneeId,
        (k) => (
          <>
            <Avatar id={k || null} size={24} tip={false} />
            {k ? S.users.get(k)?.name : t('Nobody')}
          </>
        ),
        (k) => ({ assigneeId: k || null }),
        (a, b) => (a[0] === 0) - (b[0] === 0) || (S.users.get(a[0])?.name || '').localeCompare(S.users.get(b[0])?.name || ''),
      );
    case 'epic':
      return by(
        (i) => epicOf(i)?.id,
        (k) => {
          const e = S.items.get(k);
          return e ? (
            <>
              <i class="dot" style={{ background: hue(e.color) }} />
              {e.summary}
            </>
          ) : (
            t('No epic')
          );
        },
        (k) => ({ parentId: k || null }),
        (a, b) => (a[0] === 0) - (b[0] === 0) || (S.items.get(a[0])?.rank ?? 0) - (S.items.get(b[0])?.rank ?? 0),
      );
    case 'priority':
      return by(
        (i) => i.priority,
        (k) => <Pri p={k} name />,
        (k) => ({ priority: k }),
        (a, b) => a[0] - b[0],
      );
    case 'type':
      return by(
        (i) => i.typeId,
        (k) => (
          <>
            <TypeIcon id={k} />
            {ty(k)?.name}
          </>
        ),
        null,
        (a, b) => ty(a[0]).sort - ty(b[0]).sort,
      );
    case 'parent': {
      const kids = [...S.items.values()].filter((i) => i.projectId === p.id && !i.archivedAt && ty(i.typeId)?.level < 0),
        ids = new Set(items.map((i) => i.id));
      const with_ = items.filter((i) => i.kids),
        rest = items.filter((i) => !i.kids);
      return [
        ...with_.map((x) => ({
          k: x.id,
          items: kids.filter((c) => c.parentId === x.id),
          head: (
            <>
              <TypeIcon id={x.typeId} />
              <Key i={x} />
              <span class="cut">{x.summary}</span>
              <span class={cx('pill', st(x.statusId)?.cat)}>{st(x.statusId)?.name}</span>
            </>
          ),
        })),
        { k: 0, items: rest.filter((i) => ids.has(i.id)), head: t('Everything else') },
      ].filter((l) => l.items.length);
    }
    default:
      return [{ k: 0, items, head: null }];
  }
}
export function Board({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    look = use(() => view().look);
  const board = p.boards.find((b) => b.id === Number(S.route.parts[3])) || p.boards[0],
    x = useFilter(`b${board.id}`, p, board),
    active = p.sprints.filter((s) => s.state === 'active'),
    [pickSp, setSp] = useState(null),
    sp = active.find((s) => s.id === pickSp) || active[0];
  const scrum = p.kind === 'scrum';
  const [round, putRound] = useState(() => (p.can.edit ? savedRound(p) : null)), // the daily stand-up, while it runs
    setRound = (r) => {
      keepRound(p, r);
      putRound(r);
    },
    turn = round?.order?.[round.at];
  const [laneOwn, setLane] = usePref(`lane.${board.id}`, board.swimlane || 'none'),
    laneP = round ? 'none' : laneOwn,
    [dense, setDense] = usePref('denseCards', !!view().dense),
    [shut, setShut] = useState([]),
    [dragging, setDrag] = useState(null),
    [add, setAdd] = useState(null),
    picked = useSel();
  useEffect(() => () => clearSel(), [board.id]);
  const cards = useMemo(() => {
    const since = new Date(Date.now() - (board.hideDoneAfter ?? 14) * 864e5).toISOString();
    return items
      .filter(
        (i) =>
          ty(i.typeId)?.level === 0 &&
          (scrum
            ? sp && (active.length > 1 && !pickSp ? active.some((s) => s.id === i.sprintId) : i.sprintId === sp.id)
            : st(i.statusId)?.cat !== 'done' || !i.resolvedAt || i.resolvedAt > since),
      )
      .sort((a, b) => a.rank - b.rank || a.id - b.id);
  }, [items, sp?.id, pickSp, scrum, board]);
  const list = useMemo(
    () => cards.filter(!round ? x.test : (i) => turn === undefined || (i.assigneeId ?? 0) === turn),
    [cards, x.test, !round, turn],
  );
  const lanes = lanesOf(laneP, list, p),
    u = unitOf(p),
    order = list.map((i) => i.id);
  const cols = board.columns.map((c) => ({ ...c, items: list.filter((i) => c.statuses.includes(i.statusId)) }));
  if (err) return <Oops e={err} />;
  if (scrum && !sp) return <NoSprint p={p} />;
  const lift = (e, i) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const ids = picked.has(i.id) ? order.filter((k) => picked.has(k)) : [i.id];
    drag(e, {
      ids,
      zone: '.zone',
      item: '.card',
      start: () =>
        setDrag({ ids, ok: new Set(ids.length === 1 ? [i.statusId, ...steps(i).map((s) => s.to)] : p.statuses.map((s) => s.id)) }),
      end: () => setDrag(null),
      drop: (z, before, after) => land(ids, Number(z.dataset.st), z.dataset.lane, before, after),
    });
  };
  const land = async (ids, to, lane, before, after) => {
    const L = lanes.find((l) => String(l.k) === lane),
      patch = L?.patch || {};
    for (const id of ids) {
      const i = S.items.get(id);
      if (!i) continue;
      const changed = Object.fromEntries(
        Object.entries(patch).filter(([k, v]) => (k !== 'parentId' ? i[k] !== v : (epicOf(i)?.id ?? null) !== v)),
      );
      if (i.statusId !== to && !(await moveTo(i, to))) return;
      if (before || after || Object.keys(changed).length)
        await placeItem(
          S.items.get(id),
          { ...changed, ...(before ? { before } : {}), ...(after ? { after } : {}) },
          { rank: rankBetween(after, before) },
        );
      after = id;
    }
  };
  const total = (l) => l.reduce((n, i) => n + sizeOf(i, u), 0);
  const zone = (c, lane, head) => {
    const own = (l) => l.filter((i) => c.statuses.includes(i.statusId));
    const l = own(lane.items);
    const multi = dragging && c.statuses.filter((s) => dragging.ok.has(s)).length > 1;
    const main = c.statuses.find((s) => dragging?.ok.has(s)) ?? c.statuses[0];
    return (
      <div
        class={cx('zone', dragging && !c.statuses.some((s) => dragging.ok.has(s)) && 'no')}
        data-st={main}
        data-lane={lane.k}
        data-no={dragging && !c.statuses.some((s) => dragging.ok.has(s)) ? '' : undefined}
      >
        {l.map((i) => (
          <Card
            key={i.id}
            i={i}
            show={board.show}
            stripe={board.colorBy}
            dense={dense}
            on={picked.has(i.id)}
            onPointerDown={(e) => lift(e, i)}
            onPick={(e) => pickItem(i.id, e, order)}
          />
        ))}
        {multi && (
          <div class="splits">
            {c.statuses
              .filter((s) => dragging.ok.has(s))
              .map((s) => (
                <div key={s} class="zone split" data-st={s} data-lane={lane.k}>
                  {st(s)?.name}
                </div>
              ))}
          </div>
        )}
        {!dragging &&
          head !== false &&
          (add === `${c.name}|${lane.k}` ? (
            <QuickAdd
              p={p}
              base={{
                statusId: c.statuses[0],
                ...(scrum ? { sprintId: sp.id } : {}),
                ...(turn ? { assigneeId: turn } : {}),
                ...(lane.patch || {}),
              }}
              onClose={() => setAdd(null)}
            />
          ) : (
            p.can.create && (
              <button type="button" class="addcard" onClick={() => setAdd(`${c.name}|${lane.k}`)}>
                <Icon n="plus" s={16} />
                {t('Create')}
              </button>
            )
          ))}
      </div>
    );
  };
  const colHead = (c) => {
    const n = c.items.length,
      over = c.max && n > c.max,
      under = c.min && n < c.min;
    return (
      <header key={c.name} class={cx(over && 'over', under && 'under')}>
        <span class="cut">{c.name}</span>
        {c.max ? (
          <em
            data-tip={
              over ? t('Over the limit of {n}. Finish something before starting more.', { n: c.max }) : t('Limit {n}', { n: c.max })
            }
          >
            {t('{n} of {max}', { n, max: c.max })}
          </em>
        ) : (
          <em>{n}</em>
        )}
        {c.statuses.every((s) => st(s)?.cat === 'done') && <Icon n="check" s={15} w={2.4} c="donemark" />}
        <span class="sp" />
        {u !== 'count' && (
          <small>
            {fmtSizeOf(total(c.items), u)} {u === 'points' ? t('pts') : ''}
          </small>
        )}
      </header>
    );
  };
  const cssCols = { gridTemplateColumns: `repeat(${cols.length},minmax(${cols.length > 4 ? 200 : 224}px,1fr))`, '--phone': cols.length };
  return (
    <div class="boardpage">
      {look === 'digitell' && scrum && !round && <SprintCard p={p} s={sp} items={list} />}
      {round && ready && <StandUp p={p} cards={cards} round={round} set={setRound} />}
      {!round && (
        <FilterBar p={p} x={x} board={board} chips={look === 'digitell'} ids={null}>
          {active.length > 1 && (
            <Pick
              small
              value={pickSp}
              options={[{ id: null, label: t('All running sprints') }, ...active.map((s) => ({ id: s.id, label: s.name }))]}
              onChange={setSp}
            />
          )}
          {p.boards.length > 1 && (
            <Pick
              value={board.id}
              icon="columns-3"
              options={p.boards.map((b) => ({ id: b.id, label: b.name }))}
              onChange={(v) => go(`/p/${p.key}/board/${v}`)}
            />
          )}
          {scrum && look !== 'digitell' && (
            <>
              <SprintLeft s={sp} />
              {p.can.sprint && <Btn onClick={() => completeSprint(p, sp)}>{t('Complete sprint')}</Btn>}
            </>
          )}
          <Pick
            value={laneP}
            options={LANES()}
            onChange={setLane}
            show={(c) => <span>{laneP === 'none' ? t('Group@do') : t('Group: {name}', { name: c?.label })}</span>}
          />
          {p.can.edit && <Btn icon="users-round" label={t('Start the stand-up')} onClick={() => setRound(newRound())} />}
          {scrum && (
            <Drop align="end" width={370} button={(b) => <Btn icon="chart-no-axes-column" label={t('How the sprint is going')} {...b} />}>
              <Peek p={p} s={sp} />
            </Drop>
          )}
          <Menu
            align="end"
            button={(b) => <Btn icon="ellipsis" label={t('More actions')} {...b} />}
            items={[
              scrum && p.can.sprint && { icon: 'pencil', label: t('Edit sprint'), onClick: () => editSprint(p, sp) },
              scrum && { icon: 'chart-spline', label: t('Sprint report'), onClick: () => go(`/p/${p.key}/reports/sprint?s=${sp.id}`) },
              { icon: 'rows-3', label: t('Compact cards'), on: !!dense, onClick: () => setDense(!dense) },
              laneP !== 'none' && {
                icon: 'chevrons-down-up',
                label: shut.length ? t('Unfold all groups') : t('Fold all groups'),
                onClick: () => setShut(shut.length ? [] : lanes.map((l) => l.k)),
              },
              {
                icon: 'square-check',
                label: t('Select all cards'),
                onClick: () => order.forEach((i) => !sel.ids.has(i) && pickItem(i, null, order)),
              },
              p.can.manage && '-',
              p.can.manage && {
                icon: 'settings-2',
                label: t('Board settings'),
                onClick: () => go(`/p/${p.key}/settings/board?b=${board.id}`),
              },
            ]}
          />
        </FilterBar>
      )}
      {!ready ? (
        <Bones n={4} h={90} />
      ) : laneP === 'none' ? (
        <div class="board" style={cssCols}>
          {cols.map((c) => (
            <section class="col" key={c.name} aria-label={c.name}>
              {colHead(c)}
              <div class="colin">{zone(c, lanes[0] || { k: 0, items: [] })}</div>
            </section>
          ))}
        </div>
      ) : (
        <div class="board lanes" style={{ '--n': cols.length }}>
          <div class="lanehead" style={cssCols}>
            {cols.map(colHead)}
          </div>
          {lanes.map((l) => {
            const s = shut.includes(l.k);
            return (
              <section class="lane" key={l.k}>
                <button
                  type="button"
                  class="lanename"
                  aria-expanded={!s}
                  onClick={() => setShut(s ? shut.filter((k) => k !== l.k) : [...shut, l.k])}
                >
                  <Icon n={s ? 'chevron-right' : 'chevron-down'} s={15} />
                  {l.head}
                  <em>{plural_(l.items.length)}</em>
                </button>
                {!s && (
                  <div class="lanecols" style={cssCols}>
                    {cols.map((c) => (
                      <div class="col" key={c.name}>
                        {zone(c, l)}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          {!lanes.length && (
            <Empty small icon="search-x" title={t('Nothing matches the filters')}>
              <Btn onClick={x.clear}>{t('Clear filters')}</Btn>
            </Empty>
          )}
        </div>
      )}
      <BulkBar />
    </div>
  );
}
const plural_ = (n) => `${num(n)} ${n === 1 ? t('item') : t('items')}`;
const NoSprint = ({ p }) => {
  const next = p.sprints.find((s) => s.state === 'future'),
    last = p.sprints.filter((s) => s.state === 'closed').at(-1);
  return (
    <Empty
      icon="repeat"
      title={t('No sprint is running')}
      text={
        next
          ? t('{name} is ready in the backlog. Start it and its work shows here.', { name: next.name })
          : t('Plan a sprint in the backlog, start it, and its work shows here.')
      }
    >
      <Btn kind="hot" onClick={() => go(`/p/${p.key}/backlog`)}>
        {t('Go to the backlog')}
      </Btn>
      {last && (
        <Btn kind="quiet" onClick={() => go(`/p/${p.key}/reports/sprint?s=${last.id}`)}>
          {t('See the last sprint')}
        </Btn>
      )}
    </Empty>
  );
};
export function SprintLeft({ s }) {
  const x = leftOf(s);
  return x ? (
    <Drop
      width={330}
      button={(b) => (
        <button type="button" class={cx('left', x.late && 'late')} {...b}>
          <Icon n="timer" s={16} />
          {x.text}
        </button>
      )}
    >
      <div class="spinfo">
        <h3>{s.name}</h3>
        {s.goal && <p dir="auto">{s.goal}</p>}
        <p class="mut">
          {fmtDay(s.start)} – {fmtDay(s.end)}
        </p>
      </div>
    </Drop>
  ) : null;
}
function SprintCard({ p, s, items }) {
  const u = unitOf(p),
    all = items.reduce((n, i) => n + sizeOf(i, u), 0),
    done = items.filter((i) => st(i.statusId)?.cat === 'done').reduce((n, i) => n + sizeOf(i, u), 0);
  return (
    <section class="spcard">
      <div>
        <h2>{s.name}</h2>
        <p dir="auto">{s.goal}</p>
      </div>
      <Zig start={s.start} end={s.end} />
      <div class="spnum">
        <b>{fmtSizeOf(done, u)}</b> <span>{t('of {n} {unit}', { n: fmtSizeOf(all, u), unit: u === 'time' ? '' : unitName(u, all) })}</span>
        <small>{t('done so far')}</small>
      </div>
      {p.can.sprint && <Btn onClick={() => completeSprint(p, s)}>{t('Complete sprint')}</Btn>}
    </section>
  );
}
function Peek({ p, s }) {
  const [d, set] = useState(null);
  useEffect(() => {
    api.get(`/projects/${p.id}/reports/room`).then(set, () => set({}));
  }, []);
  const x = d?.sprint;
  return (
    <div class="peek">
      <h3>{s.name}</h3>
      {!d ? (
        <Bones n={3} />
      ) : !x ? (
        <p class="mut">{t('No sprint is running')}</p>
      ) : (
        <>
          <p>
            {x.left > 0
              ? t('{n} {unit} left, {d} working days to go', {
                  n: fmtSizeOf(x.left, d.unit),
                  unit: d.unit === 'time' ? '' : unitName(d.unit, x.left),
                  d: Math.max(0, x.days - x.day),
                })
              : t('Everything is done')}
          </p>
          <div class="peekbar">
            <i style={{ flex: x.done, background: 'var(--s-good)' }} />
            <i style={{ flex: x.prog, background: 'var(--c1)' }} />
            <i style={{ flex: x.todo, background: 'var(--line2)' }} />
          </div>
          <ul class="legend">
            <li>
              <i style={{ background: 'var(--s-good)' }} />
              {t('Done')} <b>{fmtSizeOf(x.done, d.unit)}</b>
            </li>
            <li>
              <i style={{ background: 'var(--c1)' }} />
              {t('In progress')} <b>{fmtSizeOf(x.prog, d.unit)}</b>
            </li>
            <li>
              <i style={{ background: 'var(--line2)' }} />
              {t('To do')} <b>{fmtSizeOf(x.todo, d.unit)}</b>
            </li>
          </ul>
          {x.risk && x.risk !== 'ok' && (
            <Note tone="warn">
              {t('At this pace the team reaches about {n} of {total}.', {
                n: fmtSizeOf(x.done + x.reach, d.unit),
                total: fmtSizeOf(x.total, d.unit),
              })}
            </Note>
          )}
        </>
      )}
      <div class="peekfoot">
        <a href={`#/p/${p.key}/summary`}>{t('Sprint room')}</a>
        <a href={`#/p/${p.key}/reports/burndown`}>{t('Burndown')}</a>
      </div>
    </div>
  );
}

// ---- starting, changing and completing a sprint
const LONG = [1, 2, 3, 4];
export const editSprint = (p, s) => show((done) => <SprintForm p={p} s={s} done={done} />);
export const startSprint = (p, s) => show((done) => <SprintForm p={p} s={s} start done={done} />);
function SprintForm({ p, s, start, done }) {
  const inIt = [...S.items.values()].filter((i) => i.sprintId === s?.id && ty(i.typeId)?.level === 0 && !i.archivedAt),
    u = unitOf(p),
    size = inIt.reduce((n, i) => n + sizeOf(i, u), 0);
  const [v, set] = useState({
      name: s?.name || '',
      goal: s?.goal || '',
      start: s?.start || (start ? today() : null),
      end: s?.end || (start ? addDays(today(), 13) : null),
    }),
    [vel, setVel] = useState(null),
    [busy, setBusy] = useState(false);
  const put = (x) => set({ ...v, ...x }),
    weeks = v.start && v.end ? (daysBetween(v.start, v.end) + 1) / 7 : null;
  useEffect(() => {
    if (start) api.get(`/projects/${p.id}/reports/velocity?n=5`).then(setVel, () => {});
  }, []);
  const none = inIt.filter((i) => !sizeOf(i, u)).length;
  const go_ = async () => {
    setBusy(true);
    const r = await attempt(() =>
      start
        ? api.post(`/projects/${p.id}/sprints/${s.id}/start`, v)
        : s
          ? api.patch(`/projects/${p.id}/sprints/${s.id}`, v)
          : api.post(`/projects/${p.id}/sprints`, v),
    );
    setBusy(false);
    if (r) {
      done(r);
      if (start) {
        toast(t('{name} has started', { name: v.name }));
        go(`/p/${p.key}/board`);
      }
    }
  };
  return (
    <Dialog
      title={start ? t('Start {name}', { name: s.name }) : s ? t('Edit sprint') : t('New sprint')}
      onClose={() => done(null)}
      width={540}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} onClick={go_}>
            {start ? t('Start sprint') : t('Save')}
          </Btn>
        </>
      }
    >
      {start && (
        <div class="commit">
          <b>{num(inIt.length)}</b> {noun(inIt.length, 'item', 'items')}
          <span class="sepdot" />
          <b>{fmtSizeOf(size, u)}</b> {u === 'time' ? '' : unitName(u, size)}
          {vel?.average > 0 && (
            <>
              <span class="sepdot" />
              <span class={size > vel.average * 1.15 ? 'bad-ink' : 'mut'}>
                {t('the team usually finishes {n}', { n: fmtSizeOf(Math.round(vel.average), u) })}
              </span>
            </>
          )}
        </div>
      )}
      {start && none > 0 && u !== 'count' && (
        <Note tone="warn">
          {none === 1
            ? t('One item has no estimate, so the burndown will not count it.')
            : t('{n} items have no estimate, so the burndown will not count them.', { n: none })}
        </Note>
      )}
      <Row label={t('Name')}>
        <Input value={v.name} onInput={(x) => put({ name: x })} placeholder={t('Leave empty for the next number')} />
      </Row>
      <Row label={t('How long')}>
        <div class="chips">
          {LONG.map((n) => (
            <button
              type="button"
              key={n}
              class={cx('fchip', weeks === n && 'on')}
              onClick={() => {
                const a = v.start || today();
                put({ start: a, end: addDays(a, n * 7 - 1) });
              }}
            >
              {n === 1 ? t('1 week') : t('{n} weeks', { n })}
            </button>
          ))}
        </div>
      </Row>
      <div class="two">
        <Row label={t('Starts')}>
          <DatePick value={v.start} onChange={(x) => put({ start: x })} />
        </Row>
        <Row label={t('Ends')}>
          <DatePick value={v.end} min={v.start} onChange={(x) => put({ end: x })} />
        </Row>
      </div>
      <Row label={t('Goal')} help={t('One sentence the whole team can remember.')}>
        <Area rows={2} value={v.goal} onInput={(x) => put({ goal: x })} dir="auto" />
      </Row>
    </Dialog>
  );
}
export const completeSprint = (p, s) => show((done) => <Finish p={p} s={s} done={done} />);
function Finish({ p, s, done }) {
  const all = [...S.items.values()].filter((i) => i.sprintId === s.id && ty(i.typeId)?.level === 0 && !i.archivedAt),
    open = all.filter((i) => st(i.statusId)?.cat !== 'done'),
    next = p.sprints.filter((x) => x.state === 'future');
  const [to, set] = useState(next[0]?.id ?? 'backlog'),
    [busy, setBusy] = useState(false);
  const go_ = async () => {
    setBusy(true);
    const r = await attempt(() => api.post(`/projects/${p.id}/sprints/${s.id}/complete`, { to }));
    setBusy(false);
    if (r) {
      done(true);
      toast(t('{name} is complete', { name: s.name }), {
        link: { href: `#/p/${p.key}/reports/sprint?s=${s.id}`, label: t('See the report') },
      });
      go(`/p/${p.key}/reports/sprint?s=${s.id}`);
    }
  };
  return (
    <Dialog
      title={t('Complete {name}', { name: s.name })}
      onClose={() => done(null)}
      width={460}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} onClick={go_}>
            {t('Complete sprint')}
          </Btn>
        </>
      }
    >
      <p class="say">{t('{done} done, {open} still open.', { done: plural_(all.length - open.length), open: plural_(open.length) })}</p>
      {open.length > 0 && (
        <Row label={t('Move the open items to')}>
          <Pick
            value={to}
            options={[
              ...next.map((x) => ({ id: x.id, label: x.name })),
              { id: 'new', label: t('A new sprint') },
              { id: 'backlog', label: t('Backlog') },
            ]}
            onChange={set}
          />
        </Row>
      )}
    </Dialog>
  );
}
export const removeSprint = async (p, s) => {
  if (await confirm(t('Delete {name}?', { name: s.name }), t('Its items go back to the backlog.'), t('Delete'), { bad: true }))
    attempt(() => api.del(`/projects/${p.id}/sprints/${s.id}`));
};
