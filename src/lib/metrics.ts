import { breakRules, intersectIntervals, mergeIntervals, netWindows, scheduledSoFar, subtractIntervals, totalMinutes, type DayState, type Interval, type Schedule } from './schedule.js';
import { zonedToUtc, addDays } from './time.js';

export interface DayRecord {
  taskGid: string;
  taskName: string;
  kind: 'asana_custom' | 'asana_native';
  minutes: number | null;
  countable: boolean;
  /** Present only when the record has a verified start/end with an established date. */
  interval: Interval | null;
  /** Several separate spans of work on the task that day (from–to ranges logged in comments); used instead of `interval`. */
  intervals?: Interval[];
  /** Start→End is far longer than the Total: the work happened somewhere inside it. Drawn faintly, never verified. */
  window?: Interval;
  /** Set when the time ran over the task's estimate by more than the allowance: percent over, and the estimate. */
  over?: { pct: number; estimate: number };
}
export interface TimelineSegment { start: number; end: number; taskGid: string | null; taskName: string | null; kind: DayRecord['kind'] | DaySession['kind']; /** minutes of work inside a longer Start→End window */ loose?: number; /** percent over the estimate, when beyond the allowance */ overPct?: number }
export interface DaySession { taskGid: string | null; taskName: string | null; kind: 'timer' | 'manual'; start: number; end: number | null }
export interface DayIdle { start: number; end: number }

/** A task its owner is working on now: Status "In Progress", with the Start time and estimate typed in Asana. */
export interface PlannedTask { taskGid: string; taskName: string; start: number | null; minutes: number | null; /** what the task should have had before it was started and does not */ missing?: string[]; /** the earlier day it was started on, when it has been left In Progress since then */ since?: string }
export interface PersonDayInput {
  date: string;
  schedule: Schedule;
  nowMs: number;
  asOfMs?: number | null;
  records: DayRecord[];
  sessions: DaySession[];
  idle: DayIdle[];
  completedTaskGids: string[];
  /** Tasks in progress (today only). Shown as planned blocks; never added to recorded or verified time. */
  planned?: PlannedTask[];
  /** The person is on leave that day: nothing is expected of them. Work they log anyway is still recorded. */
  onLeave?: boolean;
  /** Breaks really taken that day, recorded by a trusted person (never assumed). */
  breaks?: Interval[];
}

/** A recorded break, with what it breaks of the company's rule: started too early, ended too late, or took the day past its allowance. */
export interface DayBreak extends Interval { early?: true; late?: true; over?: true }

export interface PersonDayMetrics {
  date: string;
  dayState: DayState;
  scheduledMinutes: number;
  fullShiftMinutes: number;
  recordedMinutes: number;
  /** The day's target (8 h on a workday, 0 otherwise) and how much of it should be done by now. */
  targetMinutes: number;
  expectedSoFarMinutes: number;
  /** Recorded time as a share of what was expected by now, and of the whole target; and what is left of the target. */
  tillNowPct: number | null;
  ofTargetPct: number | null;
  remainingMinutes: number;
  recordedBySource: Record<string, number>;
  verifiedMinutes: number;
  occupancyPct: number | null;
  durationOnlyMinutes: number;
  loggedRatioPct: number | null;
  loggedRatioApplicable: boolean;
  idleMinutes: number;
  uncoveredMinutes: number;
  tasksWorkedOn: number;
  tasksCompleted: number;
  lastVerifiedAt: number | null;
  lastTask: string | null;
  running: { since: number; taskName: string | null } | null;
  /**
   * The day as drawn, from the start of the shift (or the first work, if earlier) to midnight, since work is also
   * logged in the evening. `segments` are the spans of work, one per task; `verified`/`idle` are the merged spans
   * inside the shift that the figures use; `gaps` is shift time so far with nothing recorded ("no data" — never
   * assumed to be a break or idle).
   */
  timeline: { start: number; end: number; shiftEnd: number; /** minutes of work before the bar's start: counted, not drawn */ beforeStartMinutes: number; segments: TimelineSegment[]; breaks: DayBreak[]; planned: (Interval & { taskGid: string; taskName: string; minutes: number; missing?: string[] })[]; verified: Interval[]; idle: Interval[]; gaps: Interval[]; cutoff: number } | null;
  /** Tasks in progress now, whether or not they could be placed on the timeline. */
  inProgress: PlannedTask[];
  /** A day off: no target, nothing left, not part of the team's figures. */
  onLeave: boolean;
  /** Recorded breaks that day: total minutes and how many. */
  breakMinutes: number;
  breakCount: number;
  /** The break allowed in a day, the minutes taken beyond it, and how many breaks started too early or ended too late. */
  breakAllowanceMinutes: number;
  /** The rule's two times of day, in minutes after midnight: no break before, everyone back by. */
  breakNotBeforeMinutes: number;
  breakBackByMinutes: number;
  breakOverMinutes: number;
  breakEarly: number;
  breakLate: number;
  /**
   * Idle time (the owner's rule): what has passed of the shift with no task and no recorded break. Work with a Total
   * but no usable Start and End comes off it too. This is what is *recorded*: time on a task nobody has logged yet
   * shows as idle until it is logged, except a task In Progress, which counts as work from its Start time for its
   * estimate plus the allowance.
   */
  idleTotalMinutes: number;
  /** Right now (today, during the shift): idle for how long and since what — or working, or on a break. Null otherwise. */
  idleNow: IdleNow | null;
  /** Entries of the day that ran over their estimate by more than the allowance: they need approval. */
  overEstimate: { taskGid: string; taskName: string; minutes: number; estimate: number; pct: number }[];
}

/** Where every day bar starts: 8:00 AM (minutes after midnight). */
export const TIMELINE_START_MINUTES = 8 * 60;

export type IdleNow =
  | { state: 'idle'; minutes: number; since: number; after: 'task' | 'break' | 'shift_start' | 'estimate_end'; taskName: string | null }
  | { state: 'working'; taskName: string | null; since: number }
  | { state: 'on_break'; since: number; until: number };

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

export function computePersonDay(input: PersonDayInput): PersonDayMetrics {
  const { date, schedule: s, nowMs } = input;
  const sched0 = scheduledSoFar(date, s, nowMs, input.asOfMs);
  const sched = input.onLeave ? { ...sched0, state: 'leave' as const, minutes: 0, fullMinutes: 0, elapsed: [] } : sched0;
  const cutoff = sched.cutoff;
  const dayWindow: Interval = { start: zonedToUtc(date, 0, s.timezone), end: zonedToUtc(addDays(date, 1), 0, s.timezone) };

  const recordedBySource: Record<string, number> = { asana_custom: 0, asana_native: 0, timer: 0, manual: 0 };
  const verified: Interval[] = [];
  const segments: TimelineSegment[] = [];
  const lastCandidates: { at: number; task: string | null }[] = [];
  const worked = new Set<string>();
  let durationOnly = 0;

  for (const r of input.records) {
    if (!r.countable || r.minutes === null) continue;
    recordedBySource[r.kind] = (recordedBySource[r.kind] ?? 0) + r.minutes;
    if (r.minutes > 0) worked.add(r.taskGid);
    const spans = r.intervals?.length ? r.intervals : r.interval ? [r.interval] : [];
    for (const iv of spans) {
      if (iv.start >= cutoff) continue;
      verified.push({ start: iv.start, end: Math.min(iv.end, cutoff) });
      segments.push({ start: iv.start, end: Math.min(iv.end, cutoff), taskGid: r.taskGid, taskName: r.taskName, kind: r.kind, ...(r.over ? { overPct: r.over.pct } : {}) });
      lastCandidates.push({ at: Math.min(iv.end, cutoff), task: r.taskName });
    }
    if (!spans.length) durationOnly += r.minutes;
    if (!spans.length && r.window && r.minutes > 0) lastCandidates.push({ at: Math.min(r.window.end, cutoff), task: r.taskName });
    if (!spans.length && r.window && r.minutes > 0) segments.push({ start: r.window.start, end: r.window.end, taskGid: r.taskGid, taskName: r.taskName, kind: r.kind, loose: r.minutes, ...(r.over ? { overPct: r.over.pct } : {}) });
  }

  let running: PersonDayMetrics['running'] = null;
  for (const ses of input.sessions) {
    const end = ses.end ?? nowMs;
    const clipped = intersectIntervals([{ start: ses.start, end: Math.min(end, cutoff) }], [dayWindow]);
    const mins = totalMinutes(clipped);
    if (clipped.length === 0) continue;
    recordedBySource[ses.kind] = (recordedBySource[ses.kind] ?? 0) + mins;
    verified.push(...clipped);
    for (const c of clipped) segments.push({ ...c, taskGid: ses.taskGid, taskName: ses.taskName, kind: ses.kind });
    if (ses.taskGid) worked.add(ses.taskGid);
    lastCandidates.push({ at: (clipped[clipped.length - 1] as Interval).end, task: ses.taskName });
    if (ses.end === null && cutoff >= nowMs) running = { since: ses.start, taskName: ses.taskName };
  }

  const verifiedInShift = intersectIntervals(mergeIntervals(verified), sched.elapsed);
  const verifiedMinutes = totalMinutes(verifiedInShift);
  const idleInShift = subtractIntervals(intersectIntervals(input.idle, sched.elapsed), verifiedInShift);
  const idleMinutes = totalMinutes(idleInShift);
  const uncoveredMinutes = Math.max(0, sched.minutes - verifiedMinutes - idleMinutes);
  const recordedMinutes = Object.values(recordedBySource).reduce((a, b) => a + b, 0);

  // breaks inside the day, in order; they are their own thing: not work, not idle, and not "no data"
  const rules = breakRules(s);
  const notBefore = zonedToUtc(date, rules.notBefore, s.timezone); const backBy = zonedToUtc(date, rules.backBy, s.timezone);
  let taken = 0;
  const dayBreaks: DayBreak[] = mergeIntervals(intersectIntervals(input.breaks ?? [], [dayWindow])).map((b) => {
    taken += Math.round((b.end - b.start) / 60000);
    // the break that takes the day past its allowance, and any after it, is the one "over"
    return { ...b, ...(b.start < notBefore ? { early: true as const } : {}), ...(b.end > backBy ? { late: true as const } : {}), ...(taken > rules.allowance ? { over: true as const } : {}) };
  });
  // ---- idle: the elapsed shift, less work placed in time, breaks, and tasks in progress (for their estimate plus
  // the allowance from their Start time); work with no usable times then comes off as a lump.
  const tolerance = 1 + (s.estimateTolerancePct ?? 25) / 100;
  const assumed = (input.planned ?? []).filter((x) => x.start !== null && x.minutes !== null && x.minutes > 0 && (x.start as number) < cutoff)
    .map((x) => ({ start: x.start as number, end: (x.start as number) + Math.round((x.minutes as number) * tolerance) * 60000, taskName: x.taskName }));
  const busy = mergeIntervals([...verified, ...dayBreaks, ...assumed.map((x) => ({ start: x.start, end: Math.min(x.end, cutoff) }))]);
  const idleTotalMinutes = Math.max(0, totalMinutes(subtractIntervals(sched.elapsed, busy)) - durationOnly);
  const idleNow = ((): IdleNow | null => {
    const shiftStart = sched.elapsed[0]?.start;
    if (sched.state !== 'in_progress' || shiftStart === undefined) return null;
    const onBreak = dayBreaks.find((b) => b.start <= cutoff && b.end > cutoff);
    if (onBreak) return { state: 'on_break', since: onBreak.start, until: onBreak.end };
    const current = assumed.filter((x) => x.end >= cutoff).sort((a, b) => b.start - a.start)[0];
    if (current) return { state: 'working', taskName: current.taskName, since: current.start };
    // the latest thing that ended: a task, a break, an in-progress task running out of its estimate — or the shift's start
    const ends: { at: number; after: 'task' | 'break' | 'shift_start' | 'estimate_end'; taskName: string | null }[] = [
      { at: shiftStart, after: 'shift_start' as const, taskName: null },
      ...lastCandidates.map((c) => ({ at: c.at, after: 'task' as const, taskName: c.task })),
      ...dayBreaks.filter((b) => b.end <= cutoff).map((b) => ({ at: b.end, after: 'break' as const, taskName: null })),
      ...assumed.map((x) => ({ at: x.end, after: 'estimate_end' as const, taskName: x.taskName })),
    ].filter((e) => e.at <= cutoff);
    const last = ends.sort((a, b) => b.at - a.at)[0] as (typeof ends)[number];
    if (last.after === 'task' && last.at >= cutoff) return { state: 'working', taskName: last.taskName, since: last.at };
    return { state: 'idle', minutes: Math.round((cutoff - Math.max(last.at, shiftStart)) / 60000), since: Math.max(last.at, shiftStart), after: last.at < shiftStart ? 'shift_start' : last.after, taskName: last.at < shiftStart ? null : last.taskName };
  })();
  const targetMinutes = sched.fullMinutes > 0 ? Math.min(s.targetMinutes ?? 480, sched.fullMinutes) : 0;
  const expectedSoFarMinutes = Math.min(sched.minutes, targetMinutes);
  lastCandidates.sort((a, b) => b.at - a.at);
  const last = lastCandidates[0];

  return {
    date,
    dayState: sched.state,
    scheduledMinutes: sched.minutes,
    fullShiftMinutes: sched.fullMinutes,
    recordedMinutes,
    targetMinutes,
    expectedSoFarMinutes,
    tillNowPct: pct(recordedMinutes, expectedSoFarMinutes),
    ofTargetPct: pct(recordedMinutes, targetMinutes),
    remainingMinutes: Math.max(0, targetMinutes - recordedMinutes),
    recordedBySource,
    verifiedMinutes,
    occupancyPct: pct(verifiedMinutes, sched.minutes),
    durationOnlyMinutes: durationOnly,
    loggedRatioApplicable: durationOnly > 0,
    loggedRatioPct: durationOnly > 0 ? pct(recordedMinutes, sched.minutes) : null,
    idleMinutes,
    uncoveredMinutes,
    tasksWorkedOn: worked.size,
    tasksCompleted: new Set(input.completedTaskGids).size,
    lastVerifiedAt: last?.at ?? null,
    lastTask: last?.task ?? null,
    running,
    inProgress: input.planned ?? [],
    onLeave: !!input.onLeave,
    breakMinutes: totalMinutes(dayBreaks),
    breakCount: dayBreaks.length,
    breakAllowanceMinutes: rules.allowance,
    breakNotBeforeMinutes: rules.notBefore,
    breakBackByMinutes: rules.backBy,
    breakOverMinutes: Math.max(0, totalMinutes(dayBreaks) - rules.allowance),
    breakEarly: dayBreaks.filter((b) => b.early).length,
    breakLate: dayBreaks.filter((b) => b.late).length,
    idleTotalMinutes,
    idleNow,
    overEstimate: input.records.filter((r) => r.countable && r.minutes !== null && r.over).map((r) => ({ taskGid: r.taskGid, taskName: r.taskName, minutes: r.minutes as number, estimate: (r.over as { estimate: number }).estimate, pct: (r.over as { pct: number }).pct })),
    timeline: (() => {
      const w = netWindows(date, s);
      const first = w[0]; const lastW = w[w.length - 1];
      if (!first || !lastW) return null;
      const inDay = segments.map((x) => ({ ...x, start: Math.max(x.start, dayWindow.start), end: Math.min(x.end, dayWindow.end) })).filter((x) => x.end > x.start).sort((a, b) => a.start - b.start);
      // The bar always starts at 8:00 AM (or at the shift's start when that is earlier), so the same hour sits in the
      // same place for everyone, every day. Work before that is counted as always; it is kept off the bar and its
      // minutes are named under it.
      const start = Math.min(first.start, zonedToUtc(date, TIMELINE_START_MINUTES, s.timezone));
      const beforeStartMinutes = totalMinutes(mergeIntervals(inDay.filter((x) => x.start < start).map((x) => ({ start: x.start, end: Math.min(x.end, start) }))));
      const gaps = subtractIntervals(subtractIntervals(subtractIntervals(sched.elapsed, verifiedInShift), idleInShift), dayBreaks);
      const planned = (input.planned ?? []).filter((x) => x.start !== null && x.minutes !== null && x.minutes > 0)
        .map((x) => ({ taskGid: x.taskGid, taskName: x.taskName, minutes: x.minutes as number, ...(x.missing?.length ? { missing: x.missing } : {}), start: Math.max(x.start as number, dayWindow.start), end: Math.min((x.start as number) + (x.minutes as number) * 60000, dayWindow.end) })).filter((x) => x.end > x.start);
      const onBar = <T extends Interval>(list: T[]) => list.filter((x) => x.end > start);
      return { start, end: dayWindow.end, shiftEnd: lastW.end, beforeStartMinutes, segments: onBar(inDay), breaks: onBar(dayBreaks), planned: onBar(planned), verified: verifiedInShift, idle: idleInShift, gaps, cutoff: Math.min(cutoff, dayWindow.end) };
    })(),
  };
}

export function sumMetrics(days: PersonDayMetrics[]) {
  const t = { scheduled: 0, recorded: 0, verified: 0, idle: 0, uncovered: 0, completed: 0, worked: 0, durationOnly: 0, target: 0, expected: 0, remaining: 0, over: 0, leaveDays: 0, breakMinutes: 0, breakCount: 0, breakOverMinutes: 0, breakViolations: 0, idleTotal: 0 };
  for (const d of days) {
    t.scheduled += d.scheduledMinutes; t.recorded += d.recordedMinutes; t.verified += d.verifiedMinutes;
    t.idle += d.idleMinutes; t.uncovered += d.uncoveredMinutes; t.completed += d.tasksCompleted; t.worked += d.tasksWorkedOn;
    t.durationOnly += d.durationOnlyMinutes; t.over += d.overEstimate.length; if (d.onLeave) t.leaveDays++; t.breakMinutes += d.breakMinutes; t.breakCount += d.breakCount;
    t.idleTotal += d.idleTotalMinutes;
    t.breakOverMinutes += d.breakOverMinutes; t.breakViolations += (d.breakOverMinutes > 0 ? 1 : 0) + d.breakEarly + d.breakLate;
    // days still ahead are not part of the target yet
    if (d.dayState !== 'future') { t.target += d.targetMinutes; t.expected += d.expectedSoFarMinutes; t.remaining += d.remainingMinutes; }
  }
  return { ...t, tillNowPct: pct(t.recorded, t.expected), ofTargetPct: pct(t.recorded, t.target), occupancyPct: pct(t.verified, t.scheduled), loggedRatioPct: t.durationOnly > 0 ? pct(t.recorded, t.scheduled) : null };
}
