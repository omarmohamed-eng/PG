// The project's timeline: epics and what is under them, on the dates of the sprints and the releases.
import { useMemo, useState } from 'preact/hooks';
import { api, attempt, cat, fmtDay, go, st, t, toast, ty, useLocal, usePhone, usePref, useProjectItems } from './lib.js';
import { Bones, Btn, Check, Empty, Icon, Oops, Seg } from './ui.jsx';
import { AssigneePick, StatusPick, can, save } from './bits.jsx';
import { FilterBar, useFilter } from './filter.jsx';
import { QuickAdd } from './create.jsx';
import { Gantt, ZOOMS, toToday, treeRows } from './gantt.jsx';

export function setDates(i, d) {
  const old = { start: i.start, due: i.due };
  save(i, d).then(
    (r) =>
      r &&
      toast(t('{key} is now {a} – {b}', { key: i.key, a: fmtDay(d.start), b: fmtDay(d.due) }), { undo: () => save({ ...i, ...d }, old) }),
  );
}
export const linkUp = (a, b) =>
  attempt(() => api.post(`/items/${a.key}/links`, { kind: 'blocks', to: b.key }), t('{b} now waits for {a}', { a: a.key, b: b.key }));
export function Timeline({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    x = useFilter(`tl${p.id}`, p, null),
    [zoom, setZoom] = usePref('zoom', 'months'),
    [open, setOpen] = useLocal(`tl.${p.id}`, {}),
    [doneToo, setDone] = usePref('tldone', false),
    [add, setAdd] = useState(false),
    phone = usePhone();
  const isOpen = (i) => open[i.id] ?? (!phone && cat(i) === 'prog');
  const rows = useMemo(() => {
    const list = items.filter((i) => (ty(i.typeId)?.level ?? 0) >= 0 && (doneToo || st(i.statusId)?.cat !== 'done'));
    const { epics, loose } = treeRows(list, {
      open: (i) => !!isOpen(i) || x.on > 0,
      keep: (i) => (ty(i.typeId)?.level > 0 ? !x.on || x.test(i) : x.test(i)),
    });
    const o = open.loose ?? false;
    return [
      ...epics,
      ...(loose.length ? [{ head: t('Without an epic'), key: 'loose', n: loose.length, open: o }, ...(o ? loose : [])] : []),
    ];
  }, [items, x.test, open, doneToo, phone]);
  if (err) return <Oops e={err} />;
  const toggle = (id) => {
    const r = rows.find((y) => (y.head ? y.key : y.i.id) === id);
    setOpen({ ...open, [id]: !r?.open });
  };
  const bands = useMemo(
      () =>
        p.sprints
          .filter((s) => s.start && s.end)
          .map((s) => ({
            id: s.id,
            from: s.start,
            to: s.end,
            label: s.name,
            state: s.state,
            on: () => go(s.state === 'future' ? `/p/${p.key}/backlog` : `/p/${p.key}/reports/sprint?s=${s.id}`),
          })),
      [p],
    ),
    flags = useMemo(
      () =>
        p.releases
          .filter((r) => r.date && r.status !== 'archived')
          .map((r) => ({ day: r.date, label: r.name, state: r.status, on: () => go(`/p/${p.key}/reports/release?release=${r.id}`) })),
      [p],
    );
  const folded = rows.some((r) => r.kids && !r.open);
  const cells = [
    { id: 'st', w: 122, wide: true, head: t('Status'), cell: (r) => <StatusPick i={r.i} /> },
    { id: 'who', w: 44, head: '', cell: (r) => <AssigneePick i={r.i} size={24} /> },
  ];
  return (
    <>
      <FilterBar p={p} x={x} placeholder={t('Search timeline')}>
        <Check on={doneToo} onChange={setDone} label={t('Show finished')} />
        <Btn
          icon={folded ? 'chevrons-up-down' : 'chevrons-down-up'}
          label={folded ? t('Unfold all') : t('Fold all')}
          onClick={() =>
            setOpen(Object.fromEntries([['loose', folded], ...items.filter((i) => ty(i.typeId)?.level > 0).map((i) => [i.id, folded])]))
          }
        />
        <Btn onClick={toToday}>{t('Today')}</Btn>
        <Seg value={zoom} options={ZOOMS()} onChange={setZoom} label={t('Zoom')} />
      </FilterBar>
      {!ready ? (
        <Bones n={10} h={30} />
      ) : !rows.length && !x.on && !add ? (
        <Empty
          icon="chart-gantt"
          title={t('Plan the big goals here')}
          text={t('An epic is one big goal. Give it dates, and put the items of the work under it.')}
        >
          {p.can.create && (
            <Btn kind="hot" icon="plus" onClick={() => setAdd(true)}>
              {t('Create an epic')}
            </Btn>
          )}
        </Empty>
      ) : (
        <Gantt
          rows={rows}
          zoom={zoom}
          toggle={toggle}
          cells={cells}
          bands={bands}
          flags={flags}
          title={t('Work')}
          width={phone ? 0 : 330}
          canEdit={(i) => can(i, 'edit')}
          onDates={setDates}
          onLink={linkUp}
          foot={
            p.can.create &&
            (add ? (
              <QuickAdd p={p} level={1} start="line" placeholder={t('Name of the epic')} onClose={() => setAdd(false)} />
            ) : (
              <button type="button" class="addcard" onClick={() => setAdd(true)}>
                <Icon n="plus" s={16} />
                {t('Create an epic')}
              </button>
            ))
          }
        />
      )}
    </>
  );
}
