import { addDays, parseHHMM, weekdayOf, zonedToUtc, localDateOf } from './time.js';

export interface BreakConfig { start: string; minutes: number }
export interface Schedule {
  timezone: string;
  /** 0 = Sunday ... 6 = Saturday */
  workdays: number[];
  shiftStart: string;
  shiftEnd: string;
  breaks: BreakConfig[];
  /** Hours of work expected in a full working day, in minutes (8 h unless set). */
  targetMinutes?: number;
  /** How far over its estimate a task may run before it needs approval, in percent (25 unless set). */
  estimateTolerancePct?: number;
  /** ...and by at least this many minutes (5 unless set), so a couple of minutes on a short task is never flagged. */
  estimateGraceMinutes?: number;
  /** The break a person may take in a day, in minutes (60 unless set); it may be taken in several parts. */
  breakAllowanceMinutes?: number;
  /** No break starts before this time of day (10:00 unless set)... */
  breakNotBefore?: string;
  /** ...and everyone is back from their break by this time (16:05 unless set). */
  breakBackBy?: string;
}

/** The company's break rule, in minutes: how long a day, the earliest start and the latest return (minutes after midnight). */
export function breakRules(s: Schedule): { allowance: number; notBefore: number; backBy: number } {
  return { allowance: s.breakAllowanceMinutes ?? 60, notBefore: parseHHMM(s.breakNotBefore ?? '') ?? 10 * 60, backBy: parseHHMM(s.breakBackBy ?? '') ?? 16 * 60 + 5 };
}

export const DEFAULT_SCHEDULE: Schedule = {
  timezone: 'Asia/Riyadh',
  workdays: [0, 1, 2, 3, 4],
  shiftStart: '09:00',
  shiftEnd: '18:00',
  // No fixed break: time with nothing recorded is shown as "no data", never assumed to be a break.
  // A break is only shown or deducted when one is actually recorded by a trusted source.
  breaks: [],
};

export interface Interval { start: number; end: number }

export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

export function intersectIntervals(a: Interval[], b: Interval[]): Interval[] {
  const A = mergeIntervals(a);
  const B = mergeIntervals(b);
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    const x = A[i] as Interval;
    const y = B[j] as Interval;
    const s = Math.max(x.start, y.start);
    const e = Math.min(x.end, y.end);
    if (e > s) out.push({ start: s, end: e });
    if (x.end < y.end) i++; else j++;
  }
  return out;
}

export function subtractIntervals(a: Interval[], b: Interval[]): Interval[] {
  let result = mergeIntervals(a);
  for (const cut of mergeIntervals(b)) {
    const next: Interval[] = [];
    for (const r of result) {
      if (cut.end <= r.start || cut.start >= r.end) { next.push(r); continue; }
      if (cut.start > r.start) next.push({ start: r.start, end: cut.start });
      if (cut.end < r.end) next.push({ start: cut.end, end: r.end });
    }
    result = next;
  }
  return result;
}

export const totalMinutes = (list: Interval[]): number =>
  Math.round(mergeIntervals(list).reduce((s, i) => s + (i.end - i.start), 0) / 60000);

export function validateSchedule(s: Schedule): string[] {
  const errors: string[] = [];
  const start = parseHHMM(s.shiftStart);
  const end = parseHHMM(s.shiftEnd);
  if (start === null) errors.push('shift start must be HH:MM');
  if (end === null) errors.push('shift end must be HH:MM');
  if (start !== null && end !== null && end <= start) errors.push('shift end must be after shift start');
  for (const b of s.breaks) {
    const bs = parseHHMM(b.start);
    if (bs === null) errors.push('break start must be HH:MM');
    else if (start !== null && end !== null && (bs < start || bs + b.minutes > end)) errors.push('break must fall inside the shift');
    if (!(b.minutes >= 0 && b.minutes <= 240)) errors.push('break minutes must be 0–240');
  }
  if (s.workdays.some((d) => d < 0 || d > 6)) errors.push('workdays must be 0–6');
  return errors;
}

export function isWorkday(date: string, s: Schedule): boolean {
  return s.workdays.includes(weekdayOf(date));
}

/** Net scheduled windows (shift minus breaks) for a date, as UTC intervals. */
export function netWindows(date: string, s: Schedule): Interval[] {
  if (!isWorkday(date, s)) return [];
  const start = parseHHMM(s.shiftStart) ?? 9 * 60;
  const end = parseHHMM(s.shiftEnd) ?? 18 * 60;
  const shift = [{ start: zonedToUtc(date, start, s.timezone), end: zonedToUtc(date, end, s.timezone) }];
  const breaks = s.breaks.map((b) => {
    const bs = parseHHMM(b.start) ?? 13 * 60;
    return { start: zonedToUtc(date, bs, s.timezone), end: zonedToUtc(date, bs + b.minutes, s.timezone) };
  });
  return subtractIntervals(shift, breaks);
}

export type DayState = 'non_workday' | 'future' | 'before_shift' | 'in_progress' | 'complete' | 'leave';

export interface ScheduledSoFar {
  state: DayState;
  minutes: number;
  fullMinutes: number;
  elapsed: Interval[];
  cutoff: number;
  shiftStartMs: number | null;
}

/**
 * Expected time for a date. Today: elapsed net scheduled minutes up to now (or the as-of time).
 * A completed workday: the full applicable shift (or up to the as-of time when one is given).
 */
export function scheduledSoFar(date: string, s: Schedule, nowMs: number, asOfMs?: number | null): ScheduledSoFar {
  const windows = netWindows(date, s);
  const fullMinutes = totalMinutes(windows);
  const shiftStartMs = windows[0]?.start ?? null;
  const cutoff = Math.min(asOfMs ?? Number.POSITIVE_INFINITY, nowMs);
  if (windows.length === 0) return { state: 'non_workday', minutes: 0, fullMinutes: 0, elapsed: [], cutoff, shiftStartMs };
  const first = windows[0] as Interval;
  const last = windows[windows.length - 1] as Interval;
  if (cutoff <= first.start) {
    const today = localDateOf(nowMs, s.timezone);
    return { state: date > today ? 'future' : 'before_shift', minutes: 0, fullMinutes, elapsed: [], cutoff, shiftStartMs };
  }
  const elapsed = intersectIntervals(windows, [{ start: first.start, end: cutoff }]);
  const state: DayState = cutoff >= last.end ? 'complete' : 'in_progress';
  return { state, minutes: totalMinutes(elapsed), fullMinutes, elapsed, cutoff, shiftStartMs };
}

export function previousWorkday(date: string, s: Schedule): string {
  let d = addDays(date, -1);
  for (let i = 0; i < 14 && !isWorkday(d, s); i++) d = addDays(d, -1);
  return d;
}

export function workdaysInRange(from: string, to: string, s: Schedule): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) if (isWorkday(d, s)) out.push(d);
  return out;
}
