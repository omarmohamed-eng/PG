// Items as a table: choose the columns, sort, change cells in place, pick many.
import { memo } from 'preact/compat';
import { useRef, useState } from 'preact/hooks';
import { S, T, ago, commas, cx, fmtDay, fmtFull, fmtMin, num, openItem, sprint, st, t, team, ty, user } from './lib.js';
import { Avatar, Btn, DatePick, Icon, Inline, Pick, PickList, Drop } from './ui.jsx';
import {
  Epic,
  FieldInput,
  ItemMenu,
  Key,
  PointsPick,
  PriPick,
  Square,
  StatusPick,
  TypeIcon,
  UserPick,
  can,
  epicOf,
  labelOpts,
  lateItem,
  releaseOpts,
  save,
  sprintOpts,
  BoxMark,
  TestMark,
} from './bits.jsx';
import { Parent } from './create.jsx';
import { pickAll, pickItem, useSel } from './bulk.jsx';

const names = (l, k) => l.map((x) => S.idx[k].get(x)?.name).filter(Boolean);
const When = ({ iso }) =>
  iso ? (
    <span class="mut" data-tip={fmtFull(iso)}>
      {ago(iso)}
    </span>
  ) : null;
const e = (i) => can(i, 'edit');
/** id: [title, width, cell, sort value, name in the search language] */
export const COLS = {
  type: [T('Type'), 54, (i) => <TypeIcon id={i.typeId} />, (i) => ty(i.typeId)?.name],
  key: [T('Key'), 88, (i) => <Key i={i} />, (i) => i.key.replace(/\d+$/, (n) => n.padStart(8, '0'))],
  summary: [T('Title'), 380, null, (i) => i.summary.toLowerCase()],
  status: [
    T('Status'),
    126,
    (i) => <StatusPick i={i} />,
    (i) => (({ todo: 0, prog: 1, done: 2 })[st(i.statusId)?.cat] ?? 0) * 1000 + (st(i.statusId)?.sort || 0),
  ],
  assignee: [
    T('Assignee'),
    144,
    (i) => (
      <UserPick
        plain
        small
        disabled={!can(i, 'assign')}
        value={i.assigneeId}
        projectId={i.projectId}
        onChange={(v) => save(i, { assigneeId: v })}
      />
    ),
    (i) => user(i.assigneeId)?.name || '\uffff',
  ],
  reporter: [
    T('Reporter'),
    160,
    (i) => (
      <UserPick plain small disabled={!e(i)} value={i.reporterId} projectId={i.projectId} onChange={(v) => save(i, { reporterId: v })} />
    ),
    (i) => user(i.reporterId)?.name || '\uffff',
  ],
  priority: [T('Priority'), 98, (i) => <PriPick i={i} name />, (i) => i.priority],
  points: [
    T('Points'),
    66,
    (i) => (ty(i.typeId)?.level > 0 ? <span class="mut">{i.kids?.points ? num(i.kids.points) : ''}</span> : <PointsPick i={i} />),
    (i) => i.points ?? -1,
  ],
  due: [
    T('Due date'),
    108,
    (i) => <DatePick plain small disabled={!e(i)} late={lateItem(i)} value={i.due} onChange={(v) => save(i, { due: v })} />,
    (i) => i.due || '9',
  ],
  start: [
    T('Start date'),
    108,
    (i) => <DatePick plain small disabled={!e(i)} value={i.start} onChange={(v) => save(i, { start: v })} />,
    (i) => i.start || '9',
  ],
  sprint: [
    T('Sprint'),
    136,
    (i) => {
      const p = S.projects.get(i.projectId);
      return p?.kind === 'scrum' && ty(i.typeId)?.level === 0 ? (
        <Pick
          plain
          small
          disabled={!e(i)}
          value={i.sprintId}
          options={() => sprintOpts(p)}
          show={(c) => <span class="cut">{i.sprintId ? sprint(i.sprintId)?.name : c ? t('Backlog') : ''}</span>}
          onChange={(v) => save(i, { sprintId: v })}
        />
      ) : null;
    },
    (i) => i.sprintId || 1e9,
  ],
  parent: [
    T('Epic'),
    140,
    (i) => {
      const x = epicOf(i),
        p = S.projects.get(i.projectId),
        lv = ty(i.typeId)?.level;
      return e(i) && lv === 0 && p ? (
        <Parent
          plain
          small
          p={p}
          lv={0}
          value={i.parentId}
          show={() => (x ? <Epic e={x} /> : <span class="mut">–</span>)}
          onChange={(v) => save(i, { parentId: v })}
        />
      ) : x ? (
        <Epic e={x} />
      ) : null;
    },
    (i) => epicOf(i)?.summary || '\uffff',
  ],
  labels: [
    T('Labels'),
    170,
    (i) => (
      <Pick
        plain
        small
        multi
        disabled={!e(i)}
        value={i.labels}
        options={() => labelOpts(i.labels)}
        create={(x) => save(i, { labels: [...i.labels, x.replace(/\s+/g, '-')] })}
        onChange={(v) => save(i, { labels: v })}
        show={() =>
          i.labels.length ? (
            <span class="chips one">
              {i.labels.map((l) => (
                <span class="chip mini" key={l}>
                  {l}
                </span>
              ))}
            </span>
          ) : (
            <span class="mut">–</span>
          )
        }
      />
    ),
    (i) => i.labels.join(),
  ],
  release: [
    T('Release'),
    130,
    (i) => {
      const p = S.projects.get(i.projectId);
      return p?.releases.length ? (
        <Pick
          plain
          small
          multi
          disabled={!e(i)}
          value={i.releases}
          options={() => releaseOpts(p)}
          onChange={(v) => save(i, { releases: v })}
          show={() => <span class="cut">{commas(names(i.releases, 'releases')) || <span class="mut">–</span>}</span>}
        />
      ) : null;
    },
    (i) => names(i.releases, 'releases').join() || '\uffff',
  ],
  component: [
    T('Components'),
    150,
    (i) => <span class="cut">{commas(names(i.components, 'components'))}</span>,
    (i) => names(i.components, 'components').join() || '\uffff',
  ],
  project: [
    T('Project'),
    150,
    (i) => {
      const p = S.projects.get(i.projectId);
      return (
        <span class="person">
          <Square p={p} s={19} />
          <span class="cut">{p?.name}</span>
        </span>
      );
    },
    (i) => S.projects.get(i.projectId)?.name,
  ],
  team: [T('Team'), 120, (i) => team(i.teamId)?.name, (i) => team(i.teamId)?.name || '\uffff'],
  estimate: [T('Time estimate'), 110, (i) => fmtMin(i.estimate), (i) => i.estimate ?? -1],
  spent: [T('Time spent'), 110, (i) => (i.spent ? fmtMin(i.spent) : ''), (i) => i.spent],
  resolution: [T('How it ended'), 130, (i) => i.resolution && t(i.resolution), (i) => i.resolution || '\uffff'],
  checklist: [T('Check list'), 96, (i) => <BoxMark x={i.boxes} />, (i) => (i.boxes ? i.boxes.done / i.boxes.n : 9)],
  tests: [T('Tests'), 84, (i) => <TestMark x={i.tests} />, (i) => (!i.tests ? 9 : i.tests.fail ? 0 : i.tests.pass < i.tests.n ? 1 : 2)],
  created: [T('Created'), 116, (i) => <When iso={i.createdAt} />, (i) => i.createdAt],
  updated: [T('Changed'), 116, (i) => <When iso={i.updatedAt} />, (i) => i.updatedAt],
  resolved: [T('Finished'), 116, (i) => <When iso={i.resolvedAt} />, (i) => i.resolvedAt || '9'],
};
export const FIRST = ['type', 'key', 'summary', 'status', 'assignee', 'priority', 'parent', 'points', 'due'];
const col = (id) => {
  if (COLS[id]) return COLS[id];
  const f = S.idx.fields.get(Number(String(id).slice(6)));
  return (
    f && [
      f.name,
      f.kind === 'long' ? 240 : 150,
      (i) => (
        <FieldInput
          plain
          f={f}
          disabled={!e(i)}
          value={i.fields[f.id]}
          projectId={i.projectId}
          onChange={(v) => save(i, { fields: { [f.id]: v } })}
        />
      ),
      (i) => {
        const v = i.fields[f.id];
        return f.kind === 'user' ? user(v)?.name || '\uffff' : (v ?? '\uffff');
      },
      `"${f.name}"`,
    ]
  );
};
/** Sorts by a column: "due" or "-due". */
export function sorted(list, sort) {
  if (!sort) return list;
  const down = sort[0] === '-',
    c = col(down ? sort.slice(1) : sort);
  if (!c) return list;
  const d = down ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = c[3](a),
      y = c[3](b);
    return (x < y ? -1 : x > y ? 1 : 0) * d || a.id - b.id;
  });
}
export const colName = (id) =>
  col(id)?.[4] ||
  { summary: 'summary', parent: 'epic', project: 'project', estimate: 'time', spent: 'spent', release: 'release' }[id] ||
  id;
export const columnTitle = (id) => t(col(id)?.[0] ?? id);
export const columnOpts = (fields = [...S.idx.fields.values()]) =>
  [...Object.keys(COLS), ...fields.map((f) => `field:${f.id}`)].map((id) => ({ id, label: columnTitle(id) }));
export function ColumnPick({ cols, setCols, fields }) {
  return (
    <Drop align="end" button={(b) => <Btn icon="columns-3-cog" label={t('Columns')} {...b} />}>
      <PickList
        multi
        search
        options={columnOpts(fields).filter((x) => x.id !== 'summary')}
        value={cols}
        onChange={(v, id) => setCols(cols.includes(id) ? cols.filter((x) => x !== id) : [...cols, id])}
        foot={
          <button type="button" class="link" onClick={() => setCols(FIRST)}>
            {t('Back to the usual columns')}
          </button>
        }
      />
    </Drop>
  );
}
/** Only items the person may change together get a box to tick. */
const ticks = (i) => S.projects.get(i.projectId)?.can.bulk;
const Line = memo(({ i, cols, on, order, deep = 0, kids, open, toggle, onOpen }) => (
  <tr class={cx(on && 'picked', i.archivedAt && 'gone')} data-id={i.id}>
    <td class="ck">
      {ticks(i) && (
        <input
          type="checkbox"
          class="box"
          checked={on}
          aria-label={t('Select {key}', { key: i.key })}
          onClick={(x) => pickItem(i.id, x, order)}
          onChange={() => {}}
        />
      )}
    </td>
    {cols.map((c) =>
      c === 'summary' ? (
        <td key={c} class="su">
          <div style={deep ? { paddingInlineStart: deep * 22 } : undefined}>
            {toggle &&
              (kids ? (
                <button
                  type="button"
                  class="tw"
                  aria-expanded={open}
                  aria-label={open ? t('Fold') : t('Unfold')}
                  onClick={() => toggle(i.id)}
                >
                  <Icon n={open ? 'chevron-down' : 'chevron-right'} s={15} />
                </button>
              ) : (
                <i class="tw" />
              ))}
            <a
              class={cx('cut', st(i.statusId)?.cat === 'done' && 'mut')}
              dir="auto"
              href={`#/i/${i.key}`}
              onClick={(x) => {
                if (x.ctrlKey || x.metaKey) return;
                x.preventDefault();
                (onOpen || openItem)(i.key);
              }}
            >
              {i.summary}
            </a>
            {i.blockedBy.length > 0 && (
              <span class="bad-ink" data-tip={t('Blocked by {key}', { key: commas(i.blockedBy) })}>
                <Icon n="ban" s={14} />
              </span>
            )}
            {i.flagged && (
              <span class="bad-ink" data-tip={t('Flagged as stuck')}>
                <Icon n="flag" s={14} />
              </span>
            )}
            {e(i) && <Rename i={i} />}
          </div>
        </td>
      ) : (
        <td key={c}>{col(c)?.[2]?.(i)}</td>
      ),
    )}
    <td class="mn">
      <ItemMenu i={i} />
    </td>
  </tr>
));
function Rename({ i }) {
  const [on, set] = useState(false);
  return on ? (
    <span class="rename">
      <Inline
        edit
        value={i.summary}
        label={t('Title')}
        onSave={(v) => {
          set(false);
          if (v) save(i, { summary: v });
        }}
      />
      <i ref={(x) => x && setTimeout(() => x.parentElement?.querySelector('input')?.addEventListener('blur', () => set(false)))} />
    </span>
  ) : (
    <button type="button" class="ib rn" aria-label={t('Rename')} data-tip={t('Rename')} onClick={() => set(true)}>
      <Icon n="pencil" s={14} />
    </button>
  );
}
/** rows: [{ i, deep, kids, open } | { head, n, key }] or plain items */
export function Table({ rows, cols, sort, setSort, toggle, widths = {}, setWidths, onOpen, foot }) {
  const picked = useSel(),
    ref = useRef();
  const use = cols.filter(col),
    order = rows.filter((r) => !r.head && ticks(r.i || r)).map((r) => (r.i || r).id);
  const all = order.length > 0 && order.every((x) => picked.has(x));
  const size = (id) => (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const th = ev.currentTarget.parentElement,
      w0 = th.offsetWidth,
      x0 = ev.clientX,
      d = document.dir === 'rtl' ? -1 : 1,
      cg = ref.current.querySelector(`col[data-c="${CSS.escape(id)}"]`);
    let w = w0;
    const mv = (m) => {
      w = Math.max(48, w0 + (m.clientX - x0) * d);
      cg.style.width = `${w}px`;
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      setWidths?.({ ...widths, [id]: Math.round(w) });
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  return (
    <div class={cx('tablebox', picked.size > 0 && 'picking')}>
      <table
        class="items"
        ref={ref}
        style={{ minWidth: 84 + use.reduce((n, c) => n + (widths[c] || (c === 'summary' ? 280 : col(c)[1])), 0) }}
      >
        <colgroup>
          <col style={{ width: 36 }} />
          {use.map((c) => (
            <col key={c} data-c={c} style={c === 'summary' && !widths[c] ? undefined : { width: widths[c] || col(c)[1] }} />
          ))}
          <col style={{ width: 44 }} />
        </colgroup>
        <thead>
          <tr>
            <th class="ck">
              {order.length > 0 && (
                <input
                  type="checkbox"
                  class="box"
                  checked={all}
                  aria-label={t('Select all')}
                  onChange={(x) => pickAll(order, x.currentTarget.checked)}
                />
              )}
            </th>
            {use.map((c) => {
              const at = sort === c ? 'up' : sort === `-${c}` ? 'down' : null;
              return (
                <th key={c} aria-sort={at === 'up' ? 'ascending' : at === 'down' ? 'descending' : undefined}>
                  <button type="button" onClick={() => setSort?.(at === 'up' ? `-${c}` : at === 'down' ? '' : c)}>
                    <span class="cut">{t(col(c)[0])}</span>
                    {at && <Icon n={at === 'up' ? 'arrow-up' : 'arrow-down'} s={13} w={2.2} />}
                  </button>
                  {setWidths && <i class="grip" onPointerDown={size(c)} />}
                </th>
              );
            })}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) =>
            r.head ? (
              <tr key={`h${r.key}`} class="grph">
                <td colSpan={use.length + 2}>
                  <button type="button" onClick={() => toggle?.(r.key)} aria-expanded={r.open}>
                    <Icon n={r.open ? 'chevron-down' : 'chevron-right'} s={15} />
                    {r.head}
                    <em>{num(r.n)}</em>
                  </button>
                </td>
              </tr>
            ) : (
              <Line
                key={(r.i || r).id}
                i={r.i || r}
                cols={use}
                on={picked.has((r.i || r).id)}
                order={order}
                deep={r.deep}
                kids={r.kids}
                open={r.open}
                toggle={r.i && 'kids' in r ? toggle : null}
                onOpen={onOpen}
              />
            ),
          )}
        </tbody>
      </table>
      {foot}
    </div>
  );
}
/** A short read-only table for dashboards and reports. */
export const MiniTable = ({ items, cols = ['key', 'summary', 'status', 'assignee'] }) => (
  <table class="tbl mini">
    <tbody>
      {items.map((i) => (
        <tr key={i.id} class="act" onClick={(x) => !x.target.closest('a,button') && openItem(i.key)}>
          {cols.map((c) => (
            <td key={c} class={c === 'summary' ? 'su' : undefined}>
              {c === 'summary' ? (
                <span class="cut" dir="auto">
                  {i.summary}
                </span>
              ) : c === 'key' ? (
                <span class="person">
                  <TypeIcon id={i.typeId} s={15} />
                  <Key i={i} />
                </span>
              ) : c === 'assignee' ? (
                <Avatar id={i.assigneeId} size={22} />
              ) : c === 'status' ? (
                <span class={cx('pill', st(i.statusId)?.cat)}>
                  <span class="cut">{st(i.statusId)?.name}</span>
                </span>
              ) : c === 'due' ? (
                <span class={cx('due', lateItem(i) && 'late')}>{fmtDay(i.due)}</span>
              ) : (
                col(c)?.[2]?.(i)
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);
