// Finding one item by its key or its words, in a small panel.
import { useEffect, useState } from 'preact/hooks';
import { S, api, st, t } from './lib.js';
import { Drop, Icon } from './ui.jsx';
import { Status, TypeIcon } from './bits.jsx';

/** button(p) opens the panel. onPick gets the item. skip leaves some ids out. */
export function FindItem({ button, onPick, skip = [], start = [], only, many }) {
  return (
    <Drop button={button} width={430}>
      {(close) => <Finder close={close} onPick={onPick} skip={skip} start={start} only={only} many={many} />}
    </Drop>
  );
}
export function Finder({ close, onPick, skip, start, only, many }) {
  const [q, setQ] = useState(''),
    [l, set] = useState([]),
    [at, setAt] = useState(0);
  useEffect(() => {
    let dead = false;
    const recent = () => [
      ...start,
      ...[...S.items.values()]
        .filter((i) => !i.archivedAt && st(i.statusId)?.cat !== 'done')
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .slice(0, 30),
    ];
    const tm = setTimeout(
      async () => {
        const r = q.trim() ? (await api.get(`/find?q=${encodeURIComponent(q)}`).catch(() => ({ items: [] }))).items : recent();
        if (!dead) {
          const seen = new Set(skip);
          set(r.filter((i) => !seen.has(i.id) && seen.add(i.id) && (!only || only(i))).slice(0, 10));
          setAt(0);
        }
      },
      q ? 130 : 0,
    );
    return () => {
      dead = true;
      clearTimeout(tm);
    };
  }, [q, skip.length]);
  const pick = (i) => {
    if (!i) return;
    onPick(i);
    if (!many) close();
  };
  return (
    <div
      class="pick"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setAt(Math.min(at + 1, l.length - 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setAt(Math.max(0, at - 1));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          pick(l[at]);
        }
      }}
    >
      <label class="find">
        <Icon n="search" s={15} />
        <input
          autofocus
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          placeholder={t('A key or words from the title')}
          aria-label={t('A key or words from the title')}
        />
      </label>
      <div class="opts" role="listbox">
        {l.map((i, n) => (
          <button
            type="button"
            key={i.id}
            role="option"
            aria-selected={n === at}
            class={n === at ? 'cur' : ''}
            onPointerMove={() => n !== at && setAt(n)}
            onClick={() => pick(i)}
          >
            <TypeIcon id={i.typeId} />
            <span class="key nowrap">{i.key}</span>
            <span class="lb cut" dir="auto">
              {i.summary}
            </span>
            <Status id={i.statusId} />
          </button>
        ))}
        {!l.length && <p class="none">{t('Nothing matches.')}</p>}
      </div>
    </div>
  );
}
