// Choosing several items, and the bar that changes them all at once.
import { S, api, bump, go, putItems, t, ty, uniq, use } from './lib.js';
import { Btn, DatePick, Drop, Ib, Menu, PickList, confirm } from './ui.jsx';
import { bulk, epicOpts, labelOpts, priOpts, releaseOpts, sprintOpts, userOpts } from './bits.jsx';

export const sel = { ids: new Set(), last: null, where: null };
export const picked = (id) => sel.ids.has(id);
export const useSel = () => use(() => sel.ids);
const put = (s) => {
  sel.ids = s;
  bump();
};
export const clearSel = () => {
  if (sel.ids.size) put(new Set());
  sel.last = null;
};
/** Ctrl or a tick adds one, Shift adds everything between. order is the ids as shown on the page. */
export function pickItem(id, e, order) {
  const s = new Set(sel.ids);
  if (e?.shiftKey && sel.last != null) {
    const a = order.indexOf(sel.last),
      b = order.indexOf(id);
    if (a >= 0 && b >= 0) for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) s.add(x);
  } else if (s.has(id)) s.delete(id);
  else s.add(id);
  sel.last = id;
  put(s);
}
export const pickAll = (ids, on) => {
  const s = new Set(sel.ids);
  for (const i of ids)
    if (on) s.add(i);
    else s.delete(i);
  put(s);
};

export function BulkBar() {
  const ids = useSel(),
    list = [...ids].map((i) => S.items.get(i)).filter(Boolean);
  if (!list.length) return null;
  const ps = uniq(list.map((i) => i.projectId)).map((i) => S.projects.get(i)),
    one = ps.length === 1 ? ps[0] : null;
  if (!ps.every((p) => p.can.bulk)) return null;
  const all = [...ids],
    n = all.length;
  const run = async (op) => {
    const r = await bulk(all, op, (k) => t('{n} items changed', { n: k }));
    if (r) {
      const fresh = await api.get(`/items?ids=${all.join(',')}`).catch(() => null);
      if (fresh) putItems(fresh);
      if (op.remove) all.forEach((i) => !r.failed?.some((f) => f.id === i) && S.items.delete(i));
      if (op.remove || op.archive) clearSel();
      bump();
    }
  };
  const patch = (p) => run({ patch: p });
  const L = ({ icon, label, children }) => (
    <Drop
      button={(p) => (
        <Btn small kind="quiet" icon={icon} {...p}>
          {label}
        </Btn>
      )}
    >
      {children}
    </Drop>
  );
  const statuses = uniq(ps.flatMap((p) => p.statuses.map((s) => s.name))).filter((x) =>
    ps.every((p) => p.statuses.some((s) => s.name === x)),
  );
  return (
    <div class="bulkbar" role="toolbar" aria-label={t('Change the selected items')}>
      <b>{t('{n} selected', { n })}</b>
      <L icon="user-round" label={t('Assign')}>
        {(c) => <PickList search options={userOpts(one?.id)} value={undefined} close={c} onChange={(v) => patch({ assigneeId: v })} />}
      </L>
      {statuses.length > 0 && (
        <L icon="arrow-right" label={t('Status')}>
          {(c) => <PickList options={statuses.map((s) => ({ id: s, label: s }))} close={c} onChange={(v) => run({ status: v })} />}
        </L>
      )}
      <L icon="chevrons-up" label={t('Priority')}>
        {(c) => <PickList options={priOpts()} close={c} onChange={(v) => patch({ priority: v })} />}
      </L>
      {one?.kind === 'scrum' && (
        <L icon="repeat" label={t('Sprint')}>
          {(c) => <PickList options={sprintOpts(one)} close={c} onChange={(v) => patch({ sprintId: v })} />}
        </L>
      )}
      {one && (
        <L icon="zap" label={t('Epic')}>
          {(c) => (
            <PickList options={[{ id: null, label: t('No epic') }, ...epicOpts(one)]} close={c} onChange={(v) => patch({ parentId: v })} />
          )}
        </L>
      )}
      <Menu
        button={(p) => (
          <Btn small kind="quiet" end="chevron-down" {...p}>
            {t('More')}
          </Btn>
        )}
        items={[
          {
            icon: 'tag',
            label: t('Add a label'),
            sub: (c) => (
              <PickList
                options={labelOpts()}
                close={c}
                create={(x) => patch({ addLabels: [x.replace(/\s+/g, '-')] })}
                onChange={(v) => patch({ addLabels: [v] })}
              />
            ),
          },
          {
            icon: 'tag',
            label: t('Take off a label'),
            sub: (c) => (
              <PickList
                options={uniq(list.flatMap((i) => i.labels)).map((l) => ({ id: l, label: l }))}
                close={c}
                onChange={(v) => patch({ removeLabels: [v] })}
              />
            ),
          },
          one?.releases.length > 0 && {
            icon: 'package',
            label: t('Set the release'),
            sub: (c) => <PickList options={releaseOpts(one)} close={c} onChange={(v) => patch({ releases: [v] })} />,
          },
          { icon: 'eye', label: t('Watch'), onClick: () => run({ watch: true }) },
          one?.can.edit &&
            list.some((i) => ty(i.typeId)?.level === 0) && {
              icon: 'square-stack',
              label: t('Estimate together'),
              onClick: () => go(`/p/${one.key}/estimate?items=${all.join(',')}`),
            },
          '-',
          { icon: 'flag', label: t('Flag as stuck'), onClick: () => patch({ flagged: true }) },
          { icon: 'flag-off', label: t('Remove flag'), onClick: () => patch({ flagged: false }) },
          ps.every((p) => p.can.remove) && { icon: 'archive', label: t('Archive'), onClick: () => run({ archive: true }) },
          ps.every((p) => p.can.remove) && {
            icon: 'trash-2',
            label: t('Delete'),
            bad: true,
            onClick: async () => {
              if (
                await confirm(
                  t('Delete {n} items?', { n }),
                  t('Their comments and files go with them. This cannot be undone. Archiving hides them and keeps everything.'),
                  t('Delete'),
                  { bad: true },
                )
              )
                run({ remove: true });
            },
          },
        ]}
      />
      <DatePick small plain placeholder={t('Due date')} value={null} onChange={(v) => patch({ due: v })} />
      <Ib n="x" s={16} label={t('Clear the selection')} onClick={clearSel} />
    </div>
  );
}
