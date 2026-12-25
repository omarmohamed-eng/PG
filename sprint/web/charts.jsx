// Charts drawn by hand: lines, columns, bars, bands and dots. Time runs left to right in both languages.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx, fmtAxis, fmtDay, num, t } from './lib.js';
import { Btn, Icon } from './ui.jsx';

export function useWidth() {
  const ref = useRef(),
    [w, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const f = () => set(Math.floor(el.clientWidth));
    f();
    const o = new ResizeObserver(f);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
/** Round steps from 0 that cover max. */
export function ticks(max, n = 5, whole = true) {
  if (!(max > 0)) return [0, 1];
  const raw = max / n,
    p = 10 ** Math.floor(Math.log10(raw));
  let s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw);
  if (whole) s = Math.max(1, Math.ceil(s));
  const out = [];
  for (let v = 0; v < max + s; v += s) out.push(Math.round(v * 1000) / 1000);
  return out;
}
const wide = (s) => String(s).length * 6.7;
export const Legend = ({ series }) =>
  series.length > 1 ? (
    <ul class="legend">
      {series.map((s) => (
        <li key={s.name}>
          {s.line || s.dash ? (
            <svg width="16" height="10" aria-hidden="true">
              <line x1="0" x2="16" y1="5" y2="5" stroke={s.color} stroke-width="2" stroke-dasharray={s.dash ? '4 3' : undefined} />
            </svg>
          ) : (
            <i style={{ background: s.color }} />
          )}
          {s.name}
        </li>
      ))}
    </ul>
  ) : null;
/** Title, legend, the chart, and the same numbers as a table. */
export function Figure({ title, about, series = [], table, children, end, class: c }) {
  const [asTable, set] = useState(false);
  return (
    <figure class={cx('fig', c)}>
      <figcaption>
        <div>
          <h3>{title}</h3>
          {about && <p>{about}</p>}
        </div>
        <span class="sp" />
        {end}
        {table && (
          <Btn
            small
            kind="quiet"
            icon={asTable ? 'chart-column' : 'table-2'}
            label={asTable ? t('Show the chart') : t('Show the numbers')}
            onClick={() => set(!asTable)}
          />
        )}
      </figcaption>
      {asTable ? (
        <div class="figtable">
          <table class="tbl">
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={i} class={i ? 'n' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((x, k) => (
                    <td key={k} class={k ? 'n' : undefined}>
                      {x ?? '–'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <Legend series={series} />
          {children}
        </>
      )}
    </figure>
  );
}
export const Stat = ({ label, value, note, tone, icon }) => (
  <div class="stat">
    <span>{label}</span>
    <b class={tone}>
      {icon && <Icon n={icon} s={18} w={2} />}
      {value}
    </b>
    {note && <small>{note}</small>}
  </div>
);
/** What the pointer is over: a small panel that stays inside the chart. */
function Tip({ x, y, w, head, rows }) {
  const right = x > w * 0.6;
  return (
    <div class="ctip" style={{ top: Math.max(0, y), ...(right ? { right: w - x + 12 } : { left: x + 12 }) }}>
      <b>{head}</b>
      {rows.filter(Boolean).map((r, i) => (
        <div key={i}>
          {r.color && <i style={{ background: r.color }} />}
          <strong>{r.value}</strong>
          <span>{r.name}</span>
        </div>
      ))}
    </div>
  );
}
const Yaxis = ({ tk, y, x0, x1, fmt }) =>
  tk.map((v) => (
    <g key={v}>
      <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--line2)' : 'var(--grid)'} stroke-width="1" />
      <text x={x0 - 8} y={y(v) + 4} text-anchor="end">
        {fmt(v)}
      </text>
    </g>
  ));
function Xdays({ xs, x, y, w }) {
  const n = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor(w / 84))));
  const end = xs.length - 1,
    l = xs.map((d, i) => [d, i]).filter(([, i]) => i === end || (i % n === 0 && end - i >= n * 0.75));
  return l.map(([d, i], k) => (
    <text key={d} x={x(i)} y={y} text-anchor={i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'}>
      {fmtAxis(d, l[k - 1]?.[0])}
    </text>
  ));
}
/** Named level lines. With room, the names stand beside the chart; names that would sit on each other are moved apart. */
const beside = (refs, w) => (refs.length && w > 560 ? Math.max(...refs.map((r) => wide(r.label))) + 14 : 0);
function Refs({ refs, y, x0, x1, w }) {
  const out = beside(refs, w) > 0;
  let last = -99;
  return [...refs]
    .sort((a, b) => y(a.y) - y(b.y))
    .map((r) => {
      let ty = y(r.y) + (out ? 4 : -6);
      if (ty - last < 15) ty = out ? last + 15 : y(r.y) + 15;
      last = ty;
      return (
        <g key={r.label}>
          <line x1={x0} x2={x1} y1={y(r.y)} y2={y(r.y)} stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="5 4" />
          <text x={out ? x1 + 9 : x1} y={ty} text-anchor={out ? 'start' : 'end'} class="ref">
            {r.label}
          </text>
        </g>
      );
    });
}
const keyed = (n, at, set) => (e) => {
  const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!k) return;
  e.preventDefault();
  set(Math.max(0, Math.min(n - 1, (at ?? (k > 0 ? -1 : n)) + k)));
};

/** Lines over days. series: [{ name, color, ys, area, dash, step, end }] */
export function Trend({ xs, series, refs = [], off, h = 290, fmt = num, whole = true, label, marks = [], more }) {
  const [ref, w] = useWidth(),
    [at, setAt] = useState(null);
  const ends = series.filter((s) => s.end),
    pad = { l: 46, r: ends.length ? Math.max(...ends.map((s) => wide(s.end))) + 16 : beside(refs, w) || 12, t: 16, b: 28 };
  const vs = series
    .flatMap((s) => s.ys)
    .filter((v) => v != null)
    .concat(refs.map((r) => r.y));
  const tk = ticks(Math.max(...vs, whole ? 1 : 0.1), 5, whole),
    top = tk.at(-1),
    W = Math.max(10, w - pad.l - pad.r),
    H = h - pad.t - pad.b,
    x = (i) => pad.l + (xs.length < 2 ? W / 2 : (i * W) / (xs.length - 1)),
    y = (v) => pad.t + H - (v / top) * H;
  const path = (s) => {
    let d = '',
      on = false;
    s.ys.forEach((v, i) => {
      if (v == null) {
        on = false;
        return;
      }
      d += on
        ? s.step
          ? `H${x(i).toFixed(1)}V${y(v).toFixed(1)}`
          : `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`
        : `M${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      on = true;
    });
    return d;
  };
  const area = (s) => {
    const k = s.ys.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
    return k.length > 1 ? `${path(s)}V${y(0)}H${x(k[0])}Z` : '';
  };
  let used = [];
  const endY = ends.map((s) => {
    const i = s.ys.findLastIndex((v) => v != null);
    let yy = y(s.ys[i] ?? 0) + 4;
    while (used.some((u) => Math.abs(u - yy) < 15)) yy -= 15;
    used.push(yy);
    return yy;
  });
  return (
    <div class="plot" ref={ref} dir="ltr">
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={keyed(xs.length, at, setAt)}
          onBlur={() => setAt(null)}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            setAt(Math.max(0, Math.min(xs.length - 1, Math.round(((e.clientX - b.left - pad.l) / W) * (xs.length - 1)))));
          }}
          onPointerLeave={() => setAt(null)}
        >
          {off &&
            xs.map(
              (d, i) =>
                off(d) && (
                  <rect
                    key={d}
                    x={Math.max(pad.l, x(i) - W / (xs.length - 1) / 2)}
                    width={Math.min(W / (xs.length - 1), pad.l + W - Math.max(pad.l, x(i) - W / (xs.length - 1) / 2))}
                    y={pad.t}
                    height={H}
                    fill="var(--sub)"
                  />
                ),
            )}
          <Yaxis tk={tk} y={y} x0={pad.l} x1={pad.l + W} fmt={fmt} />
          <Xdays xs={xs} x={x} y={h - 8} w={W} />
          {marks.map((m) => {
            const i = xs.indexOf(m.day);
            return (
              i >= 0 && (
                <g key={m.day + m.label}>
                  <line x1={x(i)} x2={x(i)} y1={pad.t} y2={pad.t + H} stroke="var(--line2)" stroke-dasharray="3 3" />
                  <text x={x(i)} y={pad.t - 4} text-anchor={i > xs.length * 0.8 ? 'end' : i < xs.length * 0.1 ? 'start' : 'middle'}>
                    {m.label}
                  </text>
                </g>
              )
            );
          })}
          {series.map((s) => (
            <g key={s.name}>
              {s.area && <path d={area(s)} fill={s.color} opacity=".1" />}
              <path
                d={path(s)}
                fill="none"
                stroke={s.color}
                stroke-width="2"
                stroke-linejoin="round"
                stroke-linecap="round"
                stroke-dasharray={s.dash ? '5 5' : undefined}
              />
            </g>
          ))}
          <Refs refs={refs} y={y} x0={pad.l} x1={pad.l + W} w={w} />
          {ends.map((s, k) => (
            <text key={s.name} x={pad.l + W + 9} y={endY[k]} class="endl">
              {s.end}
            </text>
          ))}
          {at != null && (
            <>
              <line x1={x(at)} x2={x(at)} y1={pad.t} y2={pad.t + H} stroke="var(--mut)" stroke-width="1" />
              {series.map(
                (s) =>
                  s.ys[at] != null && (
                    <circle key={s.name} cx={x(at)} cy={y(s.ys[at])} r="4.5" fill={s.color} stroke="var(--panel)" stroke-width="2" />
                  ),
              )}
            </>
          )}
        </svg>
      )}
      {at != null && w > 0 && (
        <Tip
          x={x(at)}
          y={pad.t + 4}
          w={w}
          head={fmtDay(xs[at], true)}
          rows={[...series.map((s) => s.ys[at] != null && { color: s.color, value: fmt(s.ys[at]), name: s.name }), ...(more?.(at) || [])]}
        />
      )}
    </div>
  );
}
const bar = (x, y, w, h, r = 4) => {
  const k = Math.min(r, h, w / 2);
  return h <= 0 ? '' : `M${x} ${y + h}V${y + k}Q${x} ${y} ${x + k} ${y}H${x + w - k}Q${x + w} ${y} ${x + w} ${y + k}V${y + h}Z`;
};
/** Columns, side by side or stacked. rows: [{ label, sub, vs, on }] */
export function Columns({ rows, series, stacked, refs = [], h = 280, fmt = num, whole = true, label, values, tip }) {
  const [ref, w] = useWidth(),
    [at, setAt] = useState(null);
  const pad = { l: 46, r: beside(refs, w) || 12, t: 20, b: 30 };
  const sum = (r) => r.vs.reduce((a, b) => a + (b || 0), 0);
  const max = Math.max(
      ...rows.map((r) => (stacked ? sum(r) : Math.max(...r.vs.map((v) => v || 0)))),
      ...refs.map((r) => r.y),
      whole ? 1 : 0.1,
    ),
    tk = ticks(max, 5, whole),
    top = tk.at(-1),
    W = Math.max(10, w - pad.l - pad.r),
    H = h - pad.t - pad.b,
    y = (v) => pad.t + H - (v / top) * H,
    band = W / rows.length,
    n = stacked ? 1 : series.length,
    bw = Math.max(3, Math.min(24, (band * 0.72 - 2 * (n - 1)) / n)),
    left = (i) => pad.l + band * i + (band - (bw * n + 2 * (n - 1))) / 2,
    every = Math.max(1, Math.ceil((Math.max(...rows.map((r) => wide(r.label))) + 10) / band));
  return (
    <div class="plot" ref={ref} dir="ltr">
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={keyed(rows.length, at, setAt)}
          onBlur={() => setAt(null)}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect(),
              i = Math.floor((e.clientX - b.left - pad.l) / band);
            setAt(i >= 0 && i < rows.length ? i : null);
          }}
          onPointerLeave={() => setAt(null)}
          onClick={() => at != null && rows[at].on?.()}
          style={at != null && rows[at].on ? { cursor: 'pointer' } : undefined}
        >
          <Yaxis tk={tk} y={y} x0={pad.l} x1={pad.l + W} fmt={fmt} />
          {at != null && <rect x={pad.l + band * at} y={pad.t} width={band} height={H} fill="var(--hover)" />}
          {rows.map((r, i) => {
            let base = 0;
            return (
              <g key={i}>
                {r.vs.map((v, k) => {
                  if (!v) return null;
                  if (stacked) {
                    const y1 = y(base + v),
                      y0 = y(base),
                      last = r.vs.slice(k + 1).every((z) => !z);
                    base += v;
                    return (
                      <path
                        key={k}
                        d={last ? bar(left(i), y1, bw, y0 - y1) : `M${left(i)} ${y1}h${bw}V${y0 - (base > v ? 0 : 0)}h${-bw}Z`}
                        fill={series[k].color}
                        stroke="var(--panel)"
                        stroke-width={r.vs.filter(Boolean).length > 1 ? 1 : 0}
                      />
                    );
                  }
                  return <path key={k} d={bar(left(i) + k * (bw + 2), y(v), bw, y(0) - y(v))} fill={series[k].color} />;
                })}
                {i % every === 0 && (
                  <text x={pad.l + band * (i + 0.5)} y={h - 9} text-anchor="middle">
                    {r.label}
                  </text>
                )}
                {values && rows.length <= 14 && (
                  <text
                    x={left(i) + (n - 1) * (bw + 2) + bw / 2}
                    y={y(stacked ? sum(r) : r.vs.at(-1) || 0) - 6}
                    text-anchor="middle"
                    class="val"
                  >
                    {fmt(stacked ? sum(r) : r.vs.at(-1) || 0)}
                  </text>
                )}
              </g>
            );
          })}
          <Refs refs={refs} y={y} x0={pad.l} x1={pad.l + W} w={w} />
        </svg>
      )}
      {at != null && w > 0 && (
        <Tip
          x={pad.l + band * (at + 0.5)}
          y={pad.t}
          w={w}
          head={rows[at].sub || rows[at].label}
          rows={[
            ...series.map((s, k) => rows[at].vs[k] != null && { color: s.color, value: fmt(rows[at].vs[k]), name: s.name }),
            ...(tip?.(at) || []),
          ]}
        />
      )}
    </div>
  );
}
/** Bars that run along the page, with names beside them. rows: [{ key, label, parts: [{ v, color, name }], value, on }] */
export function Bars({ rows, max, refs = [], fmt = num, h = 18 }) {
  const top = max || Math.max(...rows.map((r) => r.parts.reduce((a, p) => a + p.v, 0)), ...refs.map((r) => r.y), 1);
  return (
    <div class="hbars">
      {rows.map((r) => {
        const l = r.parts.filter((p) => p.v > 0),
          C = r.on ? 'button' : 'div';
        return (
          <C key={r.key} type={r.on ? 'button' : undefined} class="hbar" onClick={r.on}>
            <span class="hl">{r.label}</span>
            <span class="ht" style={{ height: h }}>
              {l.map((p, i) => (
                <i
                  key={p.name}
                  style={{
                    width: `${(p.v / top) * 100}%`,
                    background: p.color,
                    borderStartEndRadius: i === l.length - 1 ? 4 : 0,
                    borderEndEndRadius: i === l.length - 1 ? 4 : 0,
                  }}
                  data-tip={`${p.name}: ${fmt(p.v)}`}
                />
              ))}
              {refs.map((x) => (
                <em key={x.label} style={{ insetInlineStart: `${(x.y / top) * 100}%` }} />
              ))}
            </span>
            <b>{r.value ?? fmt(r.parts.reduce((a, p) => a + p.v, 0))}</b>
          </C>
        );
      })}
    </div>
  );
}
/** One colour for each step of the work: grey before it starts, blue while it is done, green after. */
export function stepColors(list) {
  const n = { todo: 0, prog: 0, done: 0 },
    all = { todo: 0, prog: 0, done: 0 };
  for (const s of list) all[s.cat]++;
  return list.map((s) => {
    const k = n[s.cat]++,
      m = all[s.cat],
      f = m < 2 ? 0.5 : k / (m - 1);
    return s.cat === 'todo'
      ? `color-mix(in oklab,var(--b-todo) ${100 - f * 38}%,var(--panel))`
      : s.cat === 'done'
        ? `color-mix(in oklab,var(--b-done) ${100 - (m < 2 ? 0 : f * 35)}%,var(--panel))`
        : `color-mix(in oklab,var(--b-from),var(--b-to) ${(m < 2 ? 0.45 : f) * 100}%)`;
  });
}
/** Bands on top of each other over days: how many items sat in each step. rows: [{ day, n: [..] }] */
export function Bands({ rows, steps, h = 330, label }) {
  const [ref, w] = useWidth(),
    [at, setAt] = useState(null);
  const xs = rows.map((r) => r.day),
    colors = stepColors(steps),
    order = steps.map((_, i) => i).reverse();
  const total = rows.map((r) => r.n.reduce((a, b) => a + b, 0)),
    low = Math.min(...rows.map((r) => steps.reduce((a, s, i) => a + (s.cat === 'done' ? r.n[i] : 0), 0))),
    base = low > Math.max(...total) * 0.45 ? low : 0;
  const pad = { l: 46, r: Math.max(...steps.map((s) => wide(s.name))) + 16, t: 12, b: 28 },
    tk = ticks(Math.max(...total) - base, 5),
    top = tk.at(-1),
    W = Math.max(10, w - pad.l - pad.r),
    H = h - pad.t - pad.b,
    x = (i) => pad.l + (i * W) / Math.max(1, rows.length - 1),
    y = (v) => pad.t + H - (Math.max(0, v - base) / top) * H;
  const acc = rows.map(() => 0);
  const used = [];
  const bands = order.map((k) => {
    const lo = [...acc];
    rows.forEach((r, i) => {
      acc[i] += r.n[k];
    });
    return { k, lo, hi: [...acc] };
  });
  return (
    <div class="plot" ref={ref} dir="ltr">
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={keyed(rows.length, at, setAt)}
          onBlur={() => setAt(null)}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            setAt(Math.max(0, Math.min(rows.length - 1, Math.round(((e.clientX - b.left - pad.l) / W) * (rows.length - 1)))));
          }}
          onPointerLeave={() => setAt(null)}
        >
          <Yaxis tk={tk} y={(v) => y(v + base)} x0={pad.l} x1={pad.l + W} fmt={(v) => num(v + base)} />
          <Xdays xs={xs} x={x} y={h - 8} w={W} />
          {bands.map((b) => (
            <path
              key={b.k}
              d={`M${b.hi.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}L${b.lo
                .map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`)
                .reverse()
                .join('L')}Z`}
              fill={colors[b.k]}
              stroke="var(--panel)"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          ))}
          {bands.map((b) => {
            const a = y(b.hi.at(-1)),
              z = y(b.lo.at(-1)),
              m = (a + z) / 2 + 4;
            if (z - a < 3 || used.some((u) => Math.abs(u - m) < 14)) return null;
            used.push(m);
            return (
              <text key={b.k} x={pad.l + W + 9} y={m} class="endl">
                {steps[b.k].name}
              </text>
            );
          })}
          {at != null && <line x1={x(at)} x2={x(at)} y1={pad.t} y2={pad.t + H} stroke="var(--ink)" stroke-width="1" />}
        </svg>
      )}
      {at != null && w > 0 && (
        <Tip
          x={x(at)}
          y={pad.t}
          w={w}
          head={fmtDay(xs[at], true)}
          rows={steps.map((s, i) => ({ color: colors[i], value: num(rows[at].n[i]), name: s.name }))}
        />
      )}
    </div>
  );
}
/** One dot for each finished item, by the day it finished and the days it took. */
export function Dots({ dots, line, refs = [], h = 320, label, onPick, fmt = num }) {
  const [ref, w] = useWidth(),
    [at, setAt] = useState(null);
  const xs = dots.map((d) => Date.parse(d.day)),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs, x0 + 864e5 * 6);
  const pad = { l: 46, r: beside(refs, w) || 14, t: 14, b: 28 };
  const cut = [...dots.map((d) => d.v)].sort((a, b) => a - b),
    p98 = cut[Math.floor(cut.length * 0.98)] ?? 1,
    max = Math.max(cut.at(-1) > p98 * 2.2 ? p98 * 1.5 : cut.at(-1) || 1, ...refs.map((r) => r.y)),
    tk = ticks(max, 5),
    top = tk.at(-1),
    W = Math.max(10, w - pad.l - pad.r),
    H = h - pad.t - pad.b,
    x = (d) => pad.l + ((Date.parse(d) - x0) / (x1 - x0)) * W,
    y = (v) => pad.t + H - (Math.min(v, top) / top) * H;
  const nd = Math.max(2, Math.floor(W / 100)),
    days = Array.from({ length: nd }, (_, i) => new Date(x0 + ((x1 - x0) * i) / (nd - 1)).toISOString().slice(0, 10));
  const hit = (e) => {
    const b = e.currentTarget.getBoundingClientRect(),
      px = e.clientX - b.left,
      py = e.clientY - b.top;
    let best = null,
      bd = 22;
    dots.forEach((d, i) => {
      const q = Math.hypot(x(d.day) - px, y(d.v) - py);
      if (q < bd) {
        bd = q;
        best = i;
      }
    });
    return best;
  };
  return (
    <div class="plot" ref={ref} dir="ltr">
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={label}
          onPointerMove={(e) => setAt(hit(e))}
          onPointerLeave={() => setAt(null)}
          onClick={() => at != null && onPick?.(dots[at])}
          style={at != null ? { cursor: 'pointer' } : undefined}
        >
          <Yaxis tk={tk} y={y} x0={pad.l} x1={pad.l + W} fmt={fmt} />
          {days.map((d, i) => (
            <text key={d + i} x={x(d)} y={h - 8} text-anchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
              {fmtAxis(d, days[i - 1])}
            </text>
          ))}
          {dots.map((d, i) => (
            <circle
              key={d.id}
              cx={x(d.day)}
              cy={y(d.v)}
              r={at === i ? 6 : 4.2}
              fill="var(--c1)"
              fill-opacity={at === i ? 1 : 0.55}
              stroke="var(--panel)"
              stroke-width="1.5"
            />
          ))}
          {line && dots.length > 2 && (
            <path
              d={`M${dots.map((d) => `${x(d.day).toFixed(1)} ${y(d[line]).toFixed(1)}`).join('L')}`}
              fill="none"
              stroke="var(--c2)"
              stroke-width="2"
              stroke-linejoin="round"
            />
          )}
          <Refs refs={refs} y={y} x0={pad.l} x1={pad.l + W} w={w} />
        </svg>
      )}
      {at != null && w > 0 && (
        <Tip
          x={x(dots[at].day)}
          y={Math.max(0, y(dots[at].v) - 30)}
          w={w}
          head={`${dots[at].key} ${dots[at].summary}`}
          rows={[{ value: `${fmt(dots[at].v)} ${t('days')}`, name: fmtDay(dots[at].day) }]}
        />
      )}
    </div>
  );
}
/** A bare line for small places. */
export function Spark({ ys, w = 120, h = 34, color = 'var(--c1)' }) {
  const max = Math.max(...ys, 1),
    p = ys.map((v, i) => `${((i * (w - 4)) / Math.max(1, ys.length - 1) + 2).toFixed(1)} ${(h - 3 - (v / max) * (h - 6)).toFixed(1)}`);
  return (
    <svg width={w} height={h} aria-hidden="true">
      <path d={`M${p.join('L')}`} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}
