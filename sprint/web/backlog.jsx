// The backlog: what is coming, in order, with the sprints it goes into and the epics it belongs to.
import { memo } from 'preact/compat';
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  S,
  api,
  attempt,
  commas,
  cx,
  fmtDay,
  fmtRange,
  go,
  openItem,
  plural,
  st,
  t,
  ty,
  use,
  useLocal,
  useProjectItems,
  useTight,
} from './lib.js';
import { Bar, Bones, Btn, Empty, Ib, Icon, Inline, Menu, Oops, hue } from './ui.jsx';
import {
  AssigneePick,
  Epic,
  ItemMenu,
  Key,
  PointsPick,
  PriPick,
  StatusPick,
  TypeIcon,
  Due,
  epicOf,
  epicOpts,
  fmtSizeOf,
  noSize,
  placeItem,
  rankBetween,
  save,
  sizeOf,
  unitName,
  unitOf,
  TestMark,
} from './bits.jsx';
import { FilterBar, useFilter } from './filter.jsx';
import { BulkBar, clearSel, pickAll, pickItem, useSel } from './bulk.jsx';
import { QuickAdd, create } from './create.jsx';
import { completeSprint, editSprint, removeSprint, startSprint } from './board.jsx';
import { drag } from './dnd.js';

const RowLine = memo(({ i, on, ticks, onDown, onPick, epic }) => {
  const e = epic && epicOf(i),
    stuck = i.blockedBy.length > 0;
  return (
    <div
      class={cx('brow', on && 'picked', i.flagged && 'flag')}
      data-id={i.id}
      tabIndex={0}
      onPointerDown={onDown}
      onClick={(x) => {
        if (x.target.closest('a,button,input')) return;
        if (ticks && (x.ctrlKey || x.metaKey || x.shiftKey)) onPick(x);
        else openItem(i.key);
      }}
      onKeyDown={(x) => {
        if (x.key === 'Enter' && x.target === x.currentTarget) openItem(i.key);
      }}
    >
      {ticks && (
        <input
          type="checkbox"
          class="box"
          checked={on}
          aria-label={t('Select {key}', { key: i.key })}
          onClick={(x) => {
            x.stopPropagation();
            onPick(x);
          }}
          onChange={() => {}}
        />
      )}
      <TypeIcon id={i.typeId} />
      <Key i={i} />
      <span class="cut sum" dir="auto">
        {i.summary}
      </span>
      {stuck && (
        <span class="bad-ink" data-tip={t('Blocked by {key}', { key: commas(i.blockedBy) })}>
          <Icon n="ban" s={15} />
        </span>
      )}
      {i.flagged && (
        <span class="bad-ink" data-tip={t('Flagged as stuck')}>
          <Icon n="flag" s={15} />
        </span>
      )}
      {e && <Epic e={e} />}
      <TestMark x={i.tests} />
      <Due i={i} />
      <StatusPick i={i} />
      <PriPick i={i} />
      {unitOf(S.projects.get(i.projectId)) === 'points' ? (
        <PointsPick i={i} />
      ) : (
        i.estimate != null && <span class="pts">{fmtSizeOf(i.estimate, 'time')}</span>
      )}
      <AssigneePick i={i} size={26} />
      <ItemMenu i={i} />
    </div>
  );
});

export function Backlog({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    x = useFilter(`l${p.id}`, p, null),
    tight = useTight(),
    [wide, setWide] = useLocal('epicside', true),
    [near, setNear] = useState(false), // where there is little room the epics stay away until someone asks for them
    [side, setSide] = tight ? [near, setNear] : [wide, setWide],
    [shut, setShut] = useLocal(`bl.${p.id}`, []),
    [add, setAdd] = useState(null),
    picked = useSel(),
    [vel, setVel] = useState(null),
    [limit, setLimit] = useState(100);
  useEffect(() => () => clearSel(), []);
  useEffect(() => {
    if (p.kind === 'scrum') api.get(`/projects/${p.id}/reports/velocity?n=5`).then(setVel, () => {});
  }, [p.id]);
  const u = unitOf(p),
    sprints = p.sprints.filter((s) => s.state !== 'closed').sort((a, b) => (b.state === 'active') - (a.state === 'active') || a.id - b.id);
  const base = useMemo(() => items.filter((i) => ty(i.typeId)?.level === 0).sort((a, b) => a.rank - b.rank || a.id - b.id), [items]);
  const vis = useMemo(() => base.filter(x.test), [base, x.test]);
  const inSp = (id) => vis.filter((i) => i.sprintId === id),
    rest = vis.filter((i) => !i.sprintId && st(i.statusId)?.cat !== 'done');
  const order = [...sprints.flatMap((s) => inSp(s.id)), ...rest].map((i) => i.id);
  if (err) return <Oops e={err} />;
  if (!ready) return <Bones n={12} h={36} />;
  const lift = (e, i) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || !p.can.edit) return;
    const ids = picked.has(i.id) ? order.filter((k) => picked.has(k)) : [i.id];
    drag(e, {
      ids,
      zone: '.zone,.eprow',
      item: '.brow',
      drop: (z, before, after) => {
        if (z.dataset.epic !== undefined) ids.forEach((id) => save(S.items.get(id), { parentId: Number(z.dataset.epic) || null }));
        else land(ids, z.dataset.sp === '0' ? null : Number(z.dataset.sp), before, after);
      },
    });
  };
  const land = async (ids, sprintId, before, after) => {
    for (const id of ids) {
      const i = S.items.get(id);
      if (!i) continue;
      await placeItem(
        i,
        { ...(i.sprintId !== sprintId ? { sprintId } : {}), ...(before ? { before } : {}), ...(after ? { after } : {}) },
        { rank: rankBetween(after, before) },
      );
      after = id;
    }
  };
  const rows = (l) =>
    l.map((i) => (
      <RowLine
        key={i.id}
        i={i}
        epic={!side || !x.f.epics.length}
        on={picked.has(i.id)}
        ticks={p.can.bulk}
        onDown={(e) => lift(e, i)}
        onPick={(e) => pickItem(i.id, e, order)}
      />
    ));
  const fold = (k) => setShut(shut.includes(k) ? shut.filter((y) => y !== k) : [...shut, k]);
  const Totals = ({ l }) => {
    const by = { todo: 0, prog: 0, done: 0 };
    for (const i of l) by[st(i.statusId)?.cat || 'todo'] += sizeOf(i, u);
    return (
      <span class="totals" data-tip={t('To do, in progress and done, in {unit}', { unit: unitName(u, 2) })}>
        {['todo', 'prog', 'done'].map((c) => (
          <span key={c} class={cx('pill', c)}>
            {fmtSizeOf(by[c], u)}
          </span>
        ))}
      </span>
    );
  };
  const Load = ({ l }) => {
    if (!vel?.average || u === 'count') return null;
    const n = l.reduce((a, i) => a + sizeOf(i, u), 0),
      r = n / vel.average;
    return (
      <span
        class={cx('load', r > 1.15 && 'over')}
        data-tip={t('The team usually finishes {n} in a sprint', { n: fmtSizeOf(Math.round(vel.average), u) })}
      >
        <span class="meter">
          <i style={{ width: `${Math.min(100, r * 100)}%` }} />
        </span>
        {r > 1.15 ? t('More than usual') : t('{n}% of the usual', { n: Math.round(r * 100) })}
      </span>
    );
  };
  const heading = (k, l, name, more, end) => (
    <header>
      <Ib
        n={shut.includes(k) ? 'chevron-right' : 'chevron-down'}
        s={16}
        label={shut.includes(k) ? t('Unfold') : t('Fold')}
        onClick={() => fold(k)}
      />
      {p.can.bulk && (
        <input
          type="checkbox"
          class="box"
          aria-label={t('Select all')}
          checked={l.length > 0 && l.every((i) => picked.has(i.id))}
          onChange={(e) =>
            pickAll(
              l.map((i) => i.id),
              e.currentTarget.checked,
            )
          }
        />
      )}
      <h3>{name}</h3>
      <span class="mut">
        {more}
        <span class={more && 'howmany'}>
          {more && t(', ')}
          {plural(l.length, 'item', 'items')}
        </span>
      </span>
      <div class="ends">{end}</div>
    </header>
  );
  const foot = (k, sprintId) =>
    p.can.create && (
      <div class="zonefoot">
        {add === k ? (
          <QuickAdd
            p={p}
            start="line"
            base={{ sprintId, ...(x.f.epics.length === 1 && x.f.epics[0] ? { parentId: x.f.epics[0] } : {}) }}
            onClose={() => setAdd(null)}
          />
        ) : (
          <button type="button" class="addcard" onClick={() => setAdd(k)}>
            <Icon n="plus" s={16} />
            {t('Create')}
          </button>
        )}
      </div>
    );
  const addSprint = () => attempt(() => api.post(`/projects/${p.id}/sprints`, {}));
  return (
    <>
      <FilterBar p={p} x={x} epic={!side} placeholder={t('Search backlog')}>
        <Btn icon="zap" on={side} onClick={() => setSide(!side)}>
          {t('Epics')}
        </Btn>
        {p.can.edit && (
          <Btn icon="square-stack" onClick={() => go(`/p/${p.key}/estimate`)}>
            {t('Estimate together')}
          </Btn>
        )}
        <Menu
          align="end"
          button={(b) => <Btn icon="ellipsis" label={t('More actions')} {...b} />}
          items={[
            { icon: 'chart-column', label: t('Velocity'), onClick: () => go(`/p/${p.key}/reports/velocity`) },
            S.admin && { icon: 'import', label: t('Import from Jira or a spreadsheet'), onClick: () => go('/admin/import') },
            {
              icon: 'chevrons-down-up',
              label: shut.length ? t('Unfold all') : t('Fold all'),
              onClick: () => setShut(shut.length ? [] : [...sprints.map((s) => s.id), 0]),
            },
          ]}
        />
      </FilterBar>
      <div class={cx('backlog', picked.size > 0 && 'picking')}>
        {side && <EpicSide p={p} x={x} />}
        <div class="sprints">
          {sprints.map((s) => {
            const l = inSp(s.id),
              on = s.state === 'active',
              firstNext = sprints.find((y) => y.state === 'future')?.id === s.id,
              canStart = !sprints.some((y) => y.state === 'active') || p.options.parallelSprints;
            return (
              <section class="spr" key={s.id}>
                {heading(
                  s.id,
                  l,
                  <>
                    {p.can.sprint ? (
                      <Inline
                        value={s.name}
                        label={t('Name')}
                        onSave={(v) => v && attempt(() => api.patch(`/projects/${p.id}/sprints/${s.id}`, { name: v }))}
                      />
                    ) : (
                      s.name
                    )}
                    {on && <span class="pill prog">{t('Running')}</span>}
                  </>,
                  s.start ? fmtRange(s.start, s.end) : '',
                  <>
                    <Load l={l} />
                    <Totals l={l} />
                    {p.can.sprint &&
                      (on ? (
                        <Btn small onClick={() => completeSprint(p, s)}>
                          {t('Complete sprint')}
                        </Btn>
                      ) : (
                        <Btn
                          small
                          kind={firstNext && canStart && l.length ? 'hot' : ''}
                          disabled={!l.length || !canStart}
                          data-tip={!canStart ? t('Complete the running sprint first') : !l.length ? t('Add items first') : undefined}
                          onClick={() => startSprint(p, s)}
                        >
                          {t('Start sprint')}
                        </Btn>
                      ))}
                    {p.can.sprint && (
                      <Menu
                        align="end"
                        button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
                        items={[
                          { icon: 'pencil', label: t('Edit sprint'), onClick: () => editSprint(p, s) },
                          l.some((i) => noSize(i, u)) && {
                            icon: 'square-stack',
                            label: t('Estimate together'),
                            onClick: () =>
                              go(
                                `/p/${p.key}/estimate?items=${l
                                  .filter((i) => noSize(i, u))
                                  .map((i) => i.id)
                                  .join(',')}`,
                              ),
                          },
                          on && { icon: 'chart-spline', label: t('Burndown'), onClick: () => go(`/p/${p.key}/reports/burndown`) },
                          !on && { icon: 'trash-2', label: t('Delete sprint'), bad: true, onClick: () => removeSprint(p, s) },
                        ]}
                      />
                    )}
                  </>,
                )}
                {s.goal && !shut.includes(s.id) && (
                  <p class="goal mut" dir="auto" style={{ padding: '0 12px 8px' }}>
                    {s.goal}
                  </p>
                )}
                {!shut.includes(s.id) && (
                  <>
                    <div class="zone" data-sp={s.id}>
                      {rows(l)}
                      {!l.length && (
                        <p class="dropnone">{x.on ? t('Nothing matches the filters') : t('Drag items here to plan this sprint')}</p>
                      )}
                    </div>
                    {foot(s.id, s.id)}
                  </>
                )}
              </section>
            );
          })}
          <section class="spr">
            {heading(
              0,
              rest,
              t('Backlog'),
              '',
              <>
                <Totals l={rest} />
                {p.kind === 'scrum' && p.can.sprint && (
                  <Btn small onClick={addSprint}>
                    {t('New sprint')}
                  </Btn>
                )}
              </>,
            )}
            {!shut.includes(0) && (
              <>
                <div class="zone" data-sp="0">
                  {rows(rest.slice(0, limit))}
                  {!rest.length &&
                    (x.on ? (
                      <p class="dropnone">{t('Nothing matches the filters')}</p>
                    ) : (
                      <Empty
                        small
                        icon="list-tree"
                        title={t('The backlog is empty')}
                        text={t('Write what the team may work on next. The most important goes on top.')}
                      />
                    ))}
                </div>
                {rest.length > limit && (
                  <Btn small onClick={() => setLimit(limit + 200)}>
                    {t('Show {n} more', { n: rest.length - limit })}
                  </Btn>
                )}
                {foot(0, null)}
              </>
            )}
          </section>
        </div>
      </div>
      <BulkBar />
    </>
  );
}
function EpicSide({ p, x }) {
  const epics = epicOpts(p)
    .map((o) => S.items.get(o.id))
    .filter((e) => st(e.statusId)?.cat !== 'done' || x.f.epics.includes(e.id));
  use(() => epics.map((e) => `${e.id}${e.summary}${e.kids?.done}${e.kids?.n}`).join());
  const pick = (id) => x.set({ epics: x.f.epics.includes(id) ? [] : [id] });
  const lv1 = p.types.find((y) => y.level === 1);
  return (
    <aside class="epicside">
      <header>
        {t('Epics')}
        <span class="sp" />
        {p.can.create && lv1 && <Ib n="plus" s={16} label={t('New epic')} onClick={() => create({ projectId: p.id, typeId: lv1.id })} />}
      </header>
      <button type="button" class={cx('eprow', x.f.epics.includes(0) && 'on')} data-epic="0" onClick={() => pick(0)}>
        <span>
          <i class="dot" />
          {t('No epic')}
        </span>
      </button>
      {epics.map((e) => (
        <button
          type="button"
          key={e.id}
          class={cx('eprow', x.f.epics.includes(e.id) && 'on')}
          data-epic={e.id}
          onClick={() => pick(e.id)}
          onDblClick={() => openItem(e.key)}
        >
          <span>
            <i class="dot" style={{ background: hue(e.color) }} />
            <b class="cut grow" style={{ fontWeight: 500 }} dir="auto">
              {e.summary}
            </b>
          </span>
          {e.kids?.n > 0 && (
            <>
              <Bar n={e.kids.n} done={e.kids.done} prog={e.kids.prog} h={5} />
              <small>
                {commas([t('{done} of {n} done', { done: e.kids.done, n: e.kids.n }), e.due && t('due {day}', { day: fmtDay(e.due) })])}
              </small>
            </>
          )}
        </button>
      ))}
      {!epics.length && (
        <p class="mut" style={{ padding: 10 }}>
          {t('Epics group work into big pieces. Drag items onto one.')}
        </p>
      )}
    </aside>
  );
}
