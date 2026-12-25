// The filter row that the board, the backlog, the timeline and the calendar share.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, T, api, cx, t, today, ty, uniq, use, useChanges, useLocal } from './lib.js';
import { Btn, Drop, Faces, Icon, Pick, PickList } from './ui.jsx';
import { epicOf, epicOpts, labelOpts, lateItem, matches, priOpts, releaseOpts, typeOpts } from './bits.jsx';

/** Ids that match a query, kept fresh while the page is open. null means no limit. */
export function useIds(jql) {
  const [s, set] = useState(null),
    tm = useRef();
  const load = () =>
    api.get(`/search?ids=1&jql=${encodeURIComponent(jql)}`).then(
      (r) => set({ jql, ids: new Set(r.ids) }),
      (e) => set({ jql, ids: new Set(), e }),
    );
  useEffect(() => {
    if (jql) load();
  }, [jql]);
  useChanges(
    () => !!jql,
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(load, 400);
    },
  );
  return jql ? (s?.jql === jql ? s : { ids: new Set(), wait: true }) : null;
}
const NONE = { q: '', users: [], types: [], pri: [], labels: [], comps: [], rel: [], epics: [], only: [], quick: [] };
export const ONLY = {
  mine: [T('My items'), (i) => i.assigneeId === S.me.id],
  late: [T('Late'), (i) => lateItem(i)],
  blocked: [T('Blocked'), (i) => i.blockedBy.length > 0 || i.flagged],
  fresh: [T('Changed today'), (i) => i.updatedAt >= `${today()}T00`],
  noest: [T('No estimate'), (i) => i.points == null && i.estimate == null],
};
export function useFilter(key, p, board) {
  const [f0, set0] = useLocal(`f.${key}`, {}),
    f = { ...NONE, ...f0 },
    [q, setQ] = useState('');
  const quick = (board?.quick || []).filter((x) => f.quick.includes(x.name));
  const own = useIds(board?.jql ? `project = ${p.key} AND (${board.jql.replace(/\bORDER BY\b[\s\S]*$/i, '')})` : ''),
    qk = useIds(
      quick.length ? `project = ${p.key} AND ${quick.map((x) => `(${x.jql.replace(/\bORDER BY\b[\s\S]*$/i, '')})`).join(' AND ')}` : '',
    );
  const n = f.types.length + f.pri.length + f.labels.length + f.comps.length + f.rel.length + f.only.length + f.quick.length;
  const on = n + f.users.length + f.epics.length + (q ? 1 : 0);
  const sig = JSON.stringify([f0, q]);
  const test = useMemo(
    () => (i) => {
      if (own && !own.ids.has(i.id)) return false;
      if (qk && !qk.ids.has(i.id)) return false;
      if (q && !matches(i, q)) return false;
      if (f.users.length && !f.users.includes(i.assigneeId ?? 0)) return false;
      if (f.types.length && !f.types.includes(i.typeId)) return false;
      if (f.pri.length && !f.pri.includes(i.priority)) return false;
      if (f.labels.length && !i.labels.some((l) => f.labels.includes(l))) return false;
      if (f.comps.length && !i.components.some((c) => f.comps.includes(c))) return false;
      if (f.rel.length && !i.releases.some((c) => f.rel.includes(c))) return false;
      if (f.epics.length && !f.epics.includes(epicOf(i)?.id ?? 0)) return false;
      return f.only.every((o) => ONLY[o]?.[1](i));
    },
    [sig, own, qk],
  );
  return {
    f,
    q,
    setQ,
    set: (x) => set0({ ...f, ...x }),
    n,
    on,
    test,
    clear: () => {
      set0({});
      setQ('');
    },
  };
}
const flip = (l, x) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);
export function FilterBar({ p, x, ids, children, placeholder, epic = true, chips, board }) {
  const { f, q, setQ, set } = x;
  const act = use(() =>
    uniq(
      [...S.items.values()].filter((i) => i.projectId === p.id && !i.archivedAt && ty(i.typeId)?.level === 0).map((i) => i.assigneeId ?? 0),
    ),
  );
  const shown = (ids || act).filter((u) => u && S.users.get(u)).sort((a, b) => S.users.get(a).name.localeCompare(S.users.get(b).name));
  if (act.includes(0)) shown.push(0);
  const Sec = ({ k, label, options }) =>
    options.length > 0 && (
      <div class="fsec">
        <h6>{label}</h6>
        <PickList multi options={options} value={f[k]} onChange={(v) => set({ [k]: v })} search={options.length > 9} />
      </div>
    );
  return (
    <div class="filters">
      <label class="find box">
        <Icon n="search" s={15} />
        <input
          data-find
          value={q}
          placeholder={placeholder || t('Search board')}
          aria-label={placeholder || t('Search board')}
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQ('');
              e.currentTarget.blur();
            }
          }}
        />
        {q && (
          <button type="button" aria-label={t('Clear')} onClick={() => setQ('')}>
            <Icon n="x" s={14} />
          </button>
        )}
      </label>
      {shown.length > 0 && (
        <Faces
          ids={shown}
          on={f.users}
          onPick={(u, e) => set({ users: e?.shiftKey || f.users.length ? flip(f.users, u || 0) : [u || 0] })}
        />
      )}
      <Drop
        width={330}
        button={(b) => (
          <Btn icon="filter" on={x.n > 0} {...b}>
            {t('Filter')}
            {x.n > 0 && <b class="cnt">{x.n}</b>}
          </Btn>
        )}
      >
        <div class="fpop">
          <Sec k="only" label={t('Show only')} options={Object.entries(ONLY).map(([id, [l]]) => ({ id, label: t(l) }))} />
          {board?.quick?.length > 0 && (
            <Sec k="quick" label={t('Quick filters')} options={board.quick.map((y) => ({ id: y.name, label: y.name }))} />
          )}
          <Sec k="types" label={t('Type')} options={typeOpts(p, 0)} />
          <Sec k="pri" label={t('Priority')} options={priOpts()} />
          <Sec k="labels" label={t('Labels')} options={labelOpts()} />
          <Sec k="comps" label={t('Components')} options={p.components.map((c) => ({ id: c.id, label: c.name }))} />
          <Sec k="rel" label={t('Release')} options={releaseOpts(p)} />
        </div>
      </Drop>
      {epic && p.types.some((y) => y.level === 1) && (
        <Pick
          multi
          value={f.epics}
          search
          options={() => [{ id: 0, label: t('No epic'), node: <i class="dot" /> }, ...epicOpts(p)]}
          onChange={(v) => set({ epics: v })}
          show={(c) => <span class="cut">{c.length ? (c.length === 1 ? c[0].label : t('{n} epics', { n: c.length })) : t('Epic')}</span>}
          class={cx('epicpick', f.epics.length && 'on')}
          clear
        />
      )}
      {chips &&
        board?.quick?.map((y) => (
          <button
            type="button"
            key={y.name}
            class={cx('fchip', f.quick.includes(y.name) && 'on')}
            aria-pressed={f.quick.includes(y.name)}
            onClick={() => set({ quick: flip(f.quick, y.name) })}
          >
            {y.name}
          </button>
        ))}
      {chips &&
        ['mine', 'blocked']
          .filter((k) => !board?.quick?.some((y) => y.name === ONLY[k][0]))
          .map((k) => (
            <button
              type="button"
              key={k}
              class={cx('fchip', f.only.includes(k) && 'on')}
              aria-pressed={f.only.includes(k)}
              onClick={() => set({ only: flip(f.only, k) })}
            >
              {t(ONLY[k][0])}
            </button>
          ))}
      {x.on > 0 && (
        <button type="button" class="link clearf" onClick={x.clear}>
          {t('Clear filters')}
        </button>
      )}
      <span class="sp" />
      {children}
    </div>
  );
}
