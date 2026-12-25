// Work on a time axis: a tree of items on one side, their dates as bars on the other. The project timeline and the plans share it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, cat, cx, fmtDay, fmtMonth, fmtRange, fmtWeekday, isRtl, openItem, t, today, ty, usePhone, useTight } from './lib.js';
import { Icon, hue } from './ui.jsx';
import { Key, TypeIcon } from './bits.jsx';
import { drag } from './dnd.js';
import { addDays, daysBetween, dow, maxDay, minDay } from '../shared/dates.js';

export const ZOOM = { weeks: 27, months: 9, quarters: 3.4 };
const RH = 38; // height of a row
const off = (d) => (S.settings.weekend || [5, 6]).includes(dow(d));
const weekStart = (d) => addDays(d, -((dow(d) - (S.settings.weekStart ?? 0) + 7) % 7));
const nextMonth = (d) => {
  const [y, m] = d.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
};

/** The dates to draw for an item. soft says they are not its own: 'sprint', 'kids', 'start' or 'due'. */
export function datesOf(i, kids = []) {
  if (i.start && i.due) return { start: i.start, due: i.due < i.start ? i.start : i.due };
  if (i.due) return { start: addDays(i.due, ty(i.typeId)?.level > 0 ? -13 : -2), due: i.due, soft: 'start' };
  if (i.start) return { start: i.start, due: addDays(i.start, ty(i.typeId)?.level > 0 ? 13 : 2), soft: 'due' };
  const s = i.sprintId && S.idx.sprints.get(i.sprintId);
  if (s?.start && s.end) return { start: s.start, due: s.end, soft: 'sprint' };
  const k = kids.filter(Boolean);
  return k.length ? { start: minDay(...k.map((x) => x.start)), due: maxDay(...k.map((x) => x.due)), soft: 'kids' } : null;
}

/**
 * rows: [{ i, deep, kids, open, at: {start, due, soft} | null, color, changed, warn } | { head, key, n, open }]
 * cells: extra columns beside the title, [{ id, w, head, cell(row) }]
 * bands: [{ id, from, to, label, state, on }] drawn under the dates; flags: [{ day, label, on }]
 * extra: rows fixed at the bottom, [{ key, h, left, right(x, px) }]
 */
export function Gantt({
  rows,
  zoom,
  toggle,
  onDates,
  onLink,
  canEdit,
  bands = [],
  flags = [],
  cells: every = [],
  links,
  bad,
  extra = [],
  foot,
  width = 400,
  title,
}) {
  const box = useRef(),
    grid = useRef(),
    phone = usePhone(),
    tight = useTight(),
    cells = tight ? every.filter((c) => !c.wide) : every, // the time is what people come for
    px = ZOOM[zoom],
    now = today(),
    [view, setView] = useState({ top: 0, left: 0, w: 1200, h: 700 }),
    [move, setMove] = useState(null),
    [aim, setAim] = useState(null),
    [wire, setWire] = useState(null);
  const W = phone ? 148 : (tight ? Math.min(width, 236) : width) + cells.reduce((a, c) => a + c.w, 0);
  const span = useMemo(() => {
    const ds = rows
      .filter((r) => r.at)
      .flatMap((r) => [r.at.start, r.at.due])
      .concat(
        bands.flatMap((b) => [b.from, b.to]),
        flags.map((f) => f.day),
      )
      .filter(Boolean);
    const lo = minDay(...ds, addDays(now, -21)),
      hi = maxDay(...ds, addDays(now, zoom === 'weeks' ? 70 : 150));
    const from = zoom === 'weeks' ? weekStart(addDays(lo, -14)) : `${addDays(lo, zoom === 'months' ? -20 : -45).slice(0, 7)}-01`;
    let n = daysBetween(from, hi) + (zoom === 'weeks' ? 28 : 75);
    n = Math.min(2200, Math.max(n, Math.ceil(2400 / px)));
    return { from, n };
  }, [rows, zoom, bands, flags]);
  const x = (d) => daysBetween(span.from, d) * px,
    total = span.n * px,
    HH = rows.length * RH,
    headH = 50 + (bands.length ? 26 : 0) + (flags.length ? 24 : 0);
  const dayAt = (cx_) => addDays(span.from, Math.floor((cx_ - grid.current.getBoundingClientRect().left) / px));
  useLayoutEffect(() => {
    const el = box.current,
      f = () => setView({ top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight });
    let raf;
    const g = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(f);
    };
    el.addEventListener('scroll', g, { passive: true });
    const o = new ResizeObserver(g);
    o.observe(el);
    f();
    return () => {
      el.removeEventListener('scroll', g);
      o.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);
  const center = useRef(null),
    show = (d, smooth) => {
      const el = box.current;
      el.scrollTo({ left: x(d) - (el.clientWidth - W) * 0.28, behavior: smooth ? 'smooth' : 'auto' });
    };
  useLayoutEffect(() => {
    show(center.current || now);
  }, [zoom]);
  useEffect(() => {
    center.current = addDays(span.from, Math.round((view.left + (view.w - W) * 0.28) / px));
  }, [view.left]);
  const was = useRef(span.from);
  useLayoutEffect(() => {
    if (was.current !== span.from) {
      box.current.scrollLeft += daysBetween(span.from, was.current) * px;
      was.current = span.from;
    }
  }, [span.from]);
  useEffect(() => {
    const f = () => show(now, true);
    addEventListener('gantt-today', f);
    return () => removeEventListener('gantt-today', f);
  });
  const a = Math.max(0, Math.floor(view.top / RH) - 6),
    z = Math.min(rows.length, Math.ceil((view.top + view.h) / RH) + 6),
    d0 = addDays(span.from, Math.max(0, Math.floor(view.left / px) - 40)),
    d1 = addDays(span.from, Math.min(span.n, Math.ceil((view.left + view.w) / px) + 40));
  const at = (r) => (move?.id === r.i?.id ? move : r.at),
    index = useMemo(() => new Map(rows.map((r, n) => [r.i?.id, n]).filter(([id]) => id)), [rows]);

  // ---- the ruler
  const months = [];
  for (let m = `${d0.slice(0, 7)}-01`; m <= d1; m = nextMonth(m)) months.push(m);
  const ticks = [];
  if (zoom === 'weeks') for (let d = d0; d <= d1; d = addDays(d, 1)) ticks.push(d);
  else if (zoom === 'months') for (let d = weekStart(d0); d <= d1; d = addDays(d, 7)) ticks.push(d);
  const quarters = months.filter((m) => ['01', '04', '07', '10'].includes(m.slice(5, 7)) || m === months[0]);
  const top =
    zoom === 'quarters'
      ? quarters.map((m) => {
          const q = Math.floor((Number(m.slice(5, 7)) - 1) / 3),
            s = `${m.slice(0, 4)}-${String(q * 3 + 1).padStart(2, '0')}-01`;
          return { d: s, w: x(nextMonth(nextMonth(nextMonth(s)))) - x(s), label: `${t('Q{n}', { n: q + 1 })} ${m.slice(0, 4)}` };
        })
      : months.map((m) => ({ d: m, w: x(nextMonth(m)) - x(m), label: fmtMonth(m) }));
  const low =
    zoom === 'weeks'
      ? ticks.map((d) => ({
          d,
          w: px,
          label: (
            <>
              <small>{fmtWeekday(d, 'narrow')}</small>
              {Number(d.slice(8))}
            </>
          ),
          c: cx('dy', off(d) && 'off', d === now && 'now'),
        }))
      : zoom === 'months'
        ? ticks.map((d) => ({ d, w: px * 7, label: Number(d.slice(8)), c: cx(now >= d && now < addDays(d, 7) && 'now') }))
        : months.map((m) => ({
            d: m,
            w: x(nextMonth(m)) - x(m),
            label: fmtMonth(m, 'short').replace(/\s*\d{4}$/, ''),
            c: cx(now.slice(0, 7) === m.slice(0, 7) && 'now'),
          }));

  // ---- moving
  const grab = (r, kind) => (e) => {
    if (!canEdit?.(r.i) || e.button) return;
    e.stopPropagation();
    const from = r.at,
      len = daysBetween(from.start, from.due);
    let d0_,
      cur = { ...from };
    const d = (cx_) => dayAt(cx_);
    d0_ = d(e.clientX);
    drag(e, {
      free: true,
      handle: kind !== 'move',
      slop: 3,
      move: (mx) => {
        const by = daysBetween(d0_, d(mx));
        const n =
          kind === 'move'
            ? { start: addDays(from.start, by), due: addDays(from.start, by + len) }
            : kind === 'l'
              ? { start: minDay(addDays(from.start, by), from.due), due: from.due }
              : { start: from.start, due: maxDay(addDays(from.due, by), from.start) };
        if (n.start !== cur.start || n.due !== cur.due) {
          cur = n;
          setMove({ id: r.i.id, ...n, kind });
        }
      },
      drop: () => {
        if (cur.start !== from.start || cur.due !== from.due) onDates(r.i, { start: cur.start, due: cur.due });
      },
      end: () => setMove(null),
    });
  };
  const link = (r, n) => (e) => {
    if (e.button) return;
    e.stopPropagation();
    const g = () => grid.current.getBoundingClientRect(),
      hit = (mx, my) => {
        const el = document.elementFromPoint(mx, my)?.closest('[data-bar]');
        return el && Number(el.dataset.bar) !== r.i.id ? Number(el.dataset.bar) : null;
      };
    drag(e, {
      free: true,
      handle: true,
      slop: 2,
      move: (mx, my) => {
        const b = g();
        setWire({ x1: x(r.at.due) + px, y1: n * RH + RH / 2, x2: mx - b.left, y2: my - b.top, to: hit(mx, my) });
      },
      drop: ({ x: mx, y: my }) => {
        const to = hit(mx, my);
        if (to) onLink(r.i, S.items.get(to) || rows[index.get(to)].i);
      },
      end: () => setWire(null),
    });
  };
  const place = (r) =>
    r.at || !canEdit?.(r.i)
      ? {}
      : {
          onPointerMove: (e) => {
            if (e.pointerType === 'mouse') {
              const d = dayAt(e.clientX);
              if (aim?.id !== r.i.id || aim.d !== d) setAim({ id: r.i.id, d });
            }
          },
          onPointerLeave: () => setAim(null),
          onClick: (e) => {
            const d = dayAt(e.clientX);
            setAim(null);
            onDates(r.i, { start: d, due: addDays(d, ty(r.i.typeId)?.level > 0 ? 27 : 4) });
          },
        };
  const key = (r) => (e) => {
    const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.key === 'Enter') {
      e.preventDefault();
      openItem(r.i.key);
    } else if (n && (e.altKey || e.shiftKey) && canEdit?.(r.i)) {
      e.preventDefault();
      onDates(
        r.i,
        e.shiftKey
          ? { start: r.at.start, due: maxDay(r.at.start, addDays(r.at.due, n)) }
          : { start: addDays(r.at.start, n), due: addDays(r.at.due, n) },
      );
    }
  };

  // ---- lines between items that wait for each other
  const wires = [];
  if (links !== false)
    rows.forEach((r, n) => {
      if (!r.i || !at(r)) return;
      for (const id of r.i.blocks || []) {
        const m = index.get(id);
        if (m === undefined || !at(rows[m]) || (Math.max(n, m) < a && Math.min(n, m) < a) || Math.min(n, m) > z) continue;
        const x1 = x(at(r).due) + px,
          y1 = n * RH + RH / 2,
          x2 = x(at(rows[m]).start),
          y2 = m * RH + RH / 2,
          down = y2 > y1 ? 1 : -1;
        const wrong = bad ? bad(r.i.id, id) : at(rows[m]).start <= at(r).due && cat(r.i) !== 'done' && cat(rows[m].i) !== 'done';
        const d =
          x2 >= x1 + 18
            ? `M${x1} ${y1}H${x2 - 11}Q${x2 - 7} ${y1} ${x2 - 7} ${y1 + 4 * down}V${y2 - 4 * down}Q${x2 - 7} ${y2} ${x2 - 3} ${y2}H${x2}`
            : `M${x1} ${y1}h6Q${x1 + 10} ${y1} ${x1 + 10} ${y1 + 4 * down}V${y1 + (RH / 2) * down}H${x2 - 10}V${y2}H${x2}`;
        wires.push({
          k: `${r.i.id}-${id}`,
          d,
          x2,
          y2,
          wrong,
          tip: wrong
            ? t('{b} starts before {a} is finished', { a: r.i.key, b: rows[m].i.key })
            : t('{b} waits for {a}', { a: r.i.key, b: rows[m].i.key }),
        });
      }
    });
  const bar = (r, n) => {
    const w = at(r);
    if (!w)
      return aim?.id === r.i.id ? (
        <div key={r.i.id} class="gbar aim" style={{ left: x(aim.d), width: (ty(r.i.typeId)?.level > 0 ? 28 : 5) * px, top: n * RH + 7 }}>
          <Icon n="plus" s={14} />
        </div>
      ) : null;
    const left = x(w.start),
      wd = Math.max(px, x(w.due) + px - left),
      done = cat(r.i) === 'done',
      k = r.i.kids,
      part = done ? 1 : k?.n ? k.done / k.n : 0,
      edit = canEdit?.(r.i),
      big = ty(r.i.typeId)?.level > 0,
      lbl = r.i.summary,
      inside = wd > lbl.length * 6.6 + 24;
    const c = r.color ?? hue(r.i.color);
    return (
      <div
        key={r.i.id}
        data-bar={r.i.id}
        class={cx(
          'gbar',
          big ? 'big' : 'small',
          done && 'done',
          w.soft && !w.kind && `soft ${w.soft}`,
          edit && 'can',
          move?.id === r.i.id && 'moving',
          r.changed && 'changed',
          r.warn && 'warn',
          links !== false && r.i.blocks?.some((id) => index.has(id)) && 'wired',
          wire?.to === r.i.id && 'hit',
        )}
        style={{ left, width: wd, top: n * RH + 7, '--c': c }}
        role="button"
        tabIndex={0}
        aria-label={`${r.i.key} ${lbl}, ${fmtDay(w.start)} – ${fmtDay(w.due)}`}
        data-tip={
          move
            ? undefined
            : `${r.i.key} ${lbl}\n${fmtDay(w.start)} – ${fmtDay(w.due)}${w.soft === 'sprint' ? `\n${t('Dates of its sprint')}` : w.soft === 'kids' ? `\n${t('Dates of what is under it')}` : ''}${r.warn ? `\n${r.warn}` : ''}`
        }
        onClick={() => openItem(r.i.key)}
        onPointerDown={grab(r, 'move')}
        onKeyDown={key(r)}
      >
        {part > 0 && <i class="gp" style={{ width: `${part * 100}%` }} />}
        {inside ? (
          <span class="cut" dir="auto">
            {lbl}
          </span>
        ) : (
          <span class="out" dir="auto">
            {lbl}
          </span>
        )}
        {edit && (
          <>
            <b class="gh l" data-nodrag onPointerDown={grab(r, 'l')} />
            <b class="gh e" data-nodrag onPointerDown={grab(r, 'r')} />
          </>
        )}
        {edit && onLink && !w.soft && (
          <b class="gd" data-nodrag data-tip={t('Drag to the item that waits for this one')} onPointerDown={link(r, n)} />
        )}
        {move?.id === r.i.id && (
          <em>
            {fmtDay(move.start)} – {fmtDay(move.due)}
          </em>
        )}
      </div>
    );
  };
  const base = (r, n) =>
    r.base && (
      <i
        key={`b${r.i.id}`}
        class="gbase"
        style={{ left: x(r.base.start), width: x(r.base.due) + px - x(r.base.start), top: n * RH + 33 }}
        data-tip={`${t('Now')}: ${fmtRange(r.base.start, r.base.due)}`}
      />
    );
  const list = rows.slice(a, z),
    dir = isRtl() ? 'rtl' : 'ltr';
  return (
    <div class="gantt" ref={box} dir="ltr" style={{ '--w': `${W}px` }}>
      <div class="gin" style={{ width: total + W }}>
        <div class="gl" style={{ width: W }} dir={dir}>
          <div class="ghl" style={{ height: headH }}>
            <b>{title}</b>
            {!phone &&
              cells.map((c) => (
                <span key={c.id} style={{ width: c.w }}>
                  {c.head}
                </span>
              ))}
          </div>
          <div style={{ height: HH, position: 'relative' }}>
            {list.map((r, k) => (
              <div
                key={r.head ? r.key : r.i.id}
                class={cx('grow_', r.head && 'head', r.changed && 'changed')}
                style={{ top: (a + k) * RH }}
              >
                {r.head ? (
                  <button type="button" class="ghead" aria-expanded={r.open} onClick={() => toggle(r.key)}>
                    <Icon n={r.open ? 'chevron-down' : 'chevron-right'} s={15} />
                    {r.head}
                    <em>{r.n}</em>
                  </button>
                ) : (
                  <>
                    <span class="gname" style={{ paddingInlineStart: (phone ? 4 : 8) + r.deep * (phone ? 10 : 22) }}>
                      {r.kids ? (
                        <button
                          type="button"
                          class="tw"
                          aria-expanded={r.open}
                          aria-label={r.open ? t('Fold') : t('Unfold')}
                          onClick={() => toggle(r.i.id)}
                        >
                          <Icon n={r.open ? 'chevron-down' : 'chevron-right'} s={15} />
                        </button>
                      ) : (
                        <i class="tw" />
                      )}
                      {!phone && <TypeIcon id={r.i.typeId} s={16} />}
                      {!phone && <Key i={r.i} />}
                      <a
                        class={cx('cut', cat(r.i) === 'done' && 'mut')}
                        dir="auto"
                        href={`#/i/${r.i.key}`}
                        onClick={(e) => {
                          if (e.ctrlKey || e.metaKey) return;
                          e.preventDefault();
                          openItem(r.i.key);
                        }}
                      >
                        {r.i.summary}
                      </a>
                      {r.changed && <i class="gdot" data-tip={t('Changed in this scenario')} />}
                    </span>
                    {!phone &&
                      cells.map((c) => (
                        <span key={c.id} class="gc" style={{ width: c.w }}>
                          {c.cell(r)}
                        </span>
                      ))}
                  </>
                )}
              </div>
            ))}
          </div>
          {foot && <div class="gfoot">{foot}</div>}
        </div>
        <div class="gr" style={{ width: total }}>
          <div class="ghr" style={{ height: headH }}>
            <div class="gt">
              {top.map((m) => (
                <span key={m.d} style={{ left: x(m.d), width: m.w }}>
                  <b>{m.label}</b>
                </span>
              ))}
            </div>
            <div class="gt low">
              {low.map((m) => (
                <span key={m.d} class={m.c} style={{ left: x(m.d), width: m.w }}>
                  {m.label}
                </span>
              ))}
            </div>
            {bands.length > 0 && (
              <div class="gbands">
                {bands.map((b) => (
                  <button
                    type="button"
                    key={b.id}
                    class={b.state}
                    style={{ left: x(b.from) + 1, width: x(b.to) + px - x(b.from) - 2 }}
                    data-tip={`${b.label}\n${fmtDay(b.from)} – ${fmtDay(b.to)}`}
                    onClick={b.on}
                  >
                    <span class="cut">{b.label}</span>
                  </button>
                ))}
              </div>
            )}
            {flags.length > 0 && (
              <div class="gflags">
                {flags.map((f, k) => (
                  <button
                    type="button"
                    key={k}
                    class={f.state}
                    style={{ left: x(f.day) + px / 2 }}
                    data-tip={`${f.label}\n${fmtDay(f.day)}`}
                    onClick={f.on}
                  >
                    <i />
                    <span>{f.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div class="gg" ref={grid} style={{ height: HH }}>
            {zoom === 'weeks'
              ? ticks.filter(off).map((d) => <i key={d} class="goff" style={{ left: x(d), width: px }} />)
              : (zoom === 'months' ? ticks : months).map((d) => <i key={d} class="gline" style={{ left: x(d) }} />)}
            {flags.map((f, k) => (
              <i key={k} class="gflag" style={{ left: x(f.day) + px / 2 }} />
            ))}
            {list.map((r, k) => (
              <div
                key={r.head ? r.key : r.i.id}
                class={cx('gline_', r.head && 'head', r.changed && 'changed')}
                style={{ top: (a + k) * RH }}
                {...(r.i ? place(r) : {})}
              />
            ))}
            <i class="gnow" style={{ left: x(now) + px / 2 }} />
            <svg class="gsvg" width={total} height={HH} aria-hidden="true">
              {wires.map((w) => (
                <g key={w.k} class={w.wrong ? 'wrong' : ''}>
                  <path d={w.d} />
                  <path class="tipp" d={`M${w.x2} ${w.y2}l-6 -4v8z`} />
                  <path class="fat" d={w.d} data-tip={w.tip} />
                </g>
              ))}
              {wire && <path class="new" d={`M${wire.x1} ${wire.y1}L${wire.x2} ${wire.y2}`} />}
            </svg>
            {list.map((r, k) => r.i && base(r, a + k))}
            {list.map((r, k) => r.i && bar(r, a + k))}
          </div>
          {foot && <div class="gfoot" />}
        </div>
        {extra.length > 0 && (
          <div class="gextra" style={{ width: total + W }}>
            {extra.map((e) => (
              <div key={e.key} class={cx('gx', e.c)} style={{ height: e.h || RH }}>
                <div class="gl" style={{ width: W }} dir={dir}>
                  {e.left}
                </div>
                <div class="gr" style={{ width: total }}>
                  {e.right?.(x, px)}
                  <i class="gnow" style={{ left: x(now) + px / 2 }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
export const ZOOMS = () => [
  { id: 'weeks', label: t('Weeks') },
  { id: 'months', label: t('Months') },
  { id: 'quarters', label: t('Quarters') },
];
export const toToday = () => dispatchEvent(new Event('gantt-today'));

/** Turns items into rows: the top of the tree first, then what is under it. */
export function treeRows(
  items,
  { open, keep = () => true, dates = (i, k) => datesOf(i, k), order = (a, b) => a.rank - b.rank, colorOf, extra = () => ({}), min = 0 },
) {
  const have = new Map(items.map((i) => [i.id, i])),
    kids = new Map();
  for (const i of items)
    if (have.has(i.parentId)) {
      if (!kids.has(i.parentId)) kids.set(i.parentId, []);
      kids.get(i.parentId).push(i);
    }
  const lv = (i) => ty(i.typeId)?.level ?? 0;
  const build = (i, deep, color) => {
    const k = (kids.get(i.id) || []).filter((x) => lv(x) >= min).sort(order),
      c = lv(i) > 0 ? hue(i.color) : color;
    const under = k.map((x) => build(x, deep + 1, c)).filter(Boolean);
    if (!under.length && !keep(i)) return null;
    const at = dates(
        i,
        under.map((u) => u[0].at),
      ),
      o = open(i, deep);
    const long = under.filter((u) => u[0].at && at && !at.soft && u[0].at.soft !== 'sprint' && u[0].at.due > at.due);
    return [
      {
        i,
        deep,
        kids: under.length > 0,
        open: o,
        at,
        color: colorOf ? colorOf(i, c) : (c ?? 'var(--b-todo)'),
        warn: long.length ? t('{key} ends after it', { key: long[0][0].i.key }) : null,
        ...extra(i),
      },
      ...(o ? under.flat() : []),
    ];
  };
  const top = items.filter((i) => !have.has(i.parentId)).sort((a, b) => lv(b) - lv(a) || order(a, b));
  return {
    epics: top.filter((i) => lv(i) > 0).flatMap((i) => build(i, 0) || []),
    loose: top
      .filter((i) => lv(i) === 0)
      .map((i) => build(i, 0))
      .filter(Boolean)
      .flat(),
  };
}
