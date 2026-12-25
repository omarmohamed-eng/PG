// The DigiTell zigzag, taken from the logo: one tooth for every working day, and a diamond for today.
import { S, fmtDay, plural, t, today } from './lib.js';
import { addDays, dow, range } from '../shared/dates.js';
export const workdays = (a, z) => (!a || !z || a > z ? [] : range(a, z).filter((d) => !(S.settings.weekend || [5, 6]).includes(dow(d))));
/** What is left of a sprint, counted in working days, the same on every page. */
export function leftOf(s) {
  if (!s?.end) return null;
  const now = today(),
    late = now > s.end,
    n = workdays(now > s.start ? addDays(now, 1) : s.start, s.end).length;
  return {
    n,
    late,
    text: late
      ? t('Ended {day}', { day: fmtDay(s.end) })
      : !n
        ? t('Last day')
        : t('{n} left', { n: plural(n, 'working day', 'working days') }),
  };
}
const path = (a, z, step, mid, h) => {
  let d = '';
  for (let i = a; i < z; i++) {
    const x = i * step;
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${(mid + h).toFixed(1)}L${(x + step / 2).toFixed(1)} ${(mid - h).toFixed(1)}L${(x + step).toFixed(1)} ${(mid + h).toFixed(1)}`;
  }
  return d;
};
export function Zig({ start, end, w = 560, big, marks }) {
  const days = workdays(start, end),
    n = days.length;
  if (!n) return null;
  const now = today(),
    day = now < start ? 0 : days.filter((d) => d <= now).length,
    step = w / n,
    h = big ? 21 : 9.5,
    mid = big ? 60 : 17,
    tx = Math.min(w, Math.max(0, (day - (now <= end && days.includes(now) ? 0.5 : 0)) * step)),
    H = big ? 120 : 48;
  return (
    <svg class={big ? 'zig big' : 'zig'} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={t('Day {d} of {n}', { d: day, n })}>
      <g fill="none" stroke-width={big ? 4.5 : 3.5} stroke-linejoin="round" stroke-linecap="round">
        <path d={path(day, n, step, mid, h)} class="off" />
        <path d={path(0, day, step, mid, h)} class="on" />
      </g>
      {marks?.map((m, i) => {
        const k = days.indexOf(m.day);
        if (k < 0) return null;
        const x = (k + 0.5) * step;
        return (
          <g key={i}>
            <path class="gem" d={`M${x} ${mid - h - 22}l6.5 9.5-6.5 9.5-6.5-9.5z`} />
            {m.label && (
              <text x={x} y={mid - h - 29} text-anchor="middle" class="now">
                {m.label}
              </text>
            )}
          </g>
        );
      })}
      {now >= start && now <= addDays(end, 0) && !big && <path class="gem" d={`M${tx} ${mid - h - 9}l6.5 9.5-6.5 9.5-6.5-9.5z`} />}
      {!big && (
        <>
          <text x="0" y="46">
            {fmtDay(start)}
          </text>
          {now >= start && now <= end && (
            <text x={Math.min(w - 90, Math.max(90, tx))} y="46" text-anchor="middle" class="now">
              {t('Today, day {d} of {n}', { d: day, n })}
            </text>
          )}
          <text x={w} y="46" text-anchor="end">
            {fmtDay(end)}
          </text>
        </>
      )}
      {big &&
        days.map(
          (d, i) =>
            (n <= 12 || i % Math.ceil(n / 10) === 0) && (
              <text key={d} x={(i + 0.5) * step} y={mid + h + 28} text-anchor="middle" class={d === now ? 'now' : d < now ? 'past' : ''}>
                {d === now ? t('Today') : fmtDay(d)}
              </text>
            ),
        )}
    </svg>
  );
}
