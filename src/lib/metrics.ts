import { intersectIntervals, mergeIntervals, netWindows, scheduledSoFar, subtractIntervals, totalMinutes, type DayState, type Interval, type Schedule } from './schedule.js';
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
}
export interface DaySession { taskGid: string | null; taskName: string | null; kind: 'timer' | 'manual'; start: number; end: number | null }
export interface DayIdle { start: number; end: number }

export interface PersonDayInput {
  date: string;
  schedule: Schedule;
  nowMs: number;
  asOfMs?: number | null;
  records: DayRecord[];
  sessions: DaySession[];
  idle: DayIdle[];
  completedTaskGids: string[];
}

export interface PersonDayMetrics {
  date: string;
  dayState: DayState;
  scheduledMinutes: number;
  fullShiftMinutes: number;
  recordedMinutes: number;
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
  /** The shift as drawn: verified and idle spans inside it, breaks, and how far the day has got. */
  timeline: { start: number; end: number; verified: Interval[]; idle: Interval[]; breaks: Interval[]; cutoff: number } | null;
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

export function computePersonDay(input: PersonDayInput): PersonDayMetrics {
  const { date, schedule: s, nowMs } = input;
  const sched = scheduledSoFar(date, s, nowMs, input.asOfMs);
  const cutoff = sched.cutoff;
  const dayWindow: Interval = { start: zonedToUtc(date, 0, s.timezone), end: zonedToUtc(addDays(date, 1), 0, s.timezone) };

  const recordedBySource: Record<string, number> = { asana_custom: 0, asana_native: 0, timer: 0, manual: 0 };
  const verified: Interval[] = [];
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
      lastCandidates.push({ at: Math.min(iv.end, cutoff), task: r.taskName });
    }
    if (!spans.length) durationOnly += r.minutes;
  }

  let running: PersonDayMetrics['running'] = null;
  for (const ses of input.sessions) {
    const end = ses.end ?? nowMs;
    const clipped = intersectIntervals([{ start: ses.start, end: Math.min(end, cutoff) }], [dayWindow]);
    const mins = totalMinutes(clipped);
    if (clipped.length === 0) continue;
    recordedBySource[ses.kind] = (recordedBySource[ses.kind] ?? 0) + mins;
    verified.push(...clipped);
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

  lastCandidates.sort((a, b) => b.at - a.at);
  const last = lastCandidates[0];

  return {
    date,
    dayState: sched.state,
    scheduledMinutes: sched.minutes,
    fullShiftMinutes: sched.fullMinutes,
    recordedMinutes,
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
    timeline: (() => {
      const w = netWindows(date, s);
      const first = w[0]; const lastW = w[w.length - 1];
      if (!first || !lastW) return null;
      return { start: first.start, end: lastW.end, verified: verifiedInShift, idle: idleInShift, breaks: subtractIntervals([{ start: first.start, end: lastW.end }], w), cutoff: Math.min(cutoff, lastW.end) };
    })(),
  };
}

export function sumMetrics(days: PersonDayMetrics[]) {
  const t = { scheduled: 0, recorded: 0, verified: 0, idle: 0, uncovered: 0, completed: 0, worked: 0, durationOnly: 0 };
  for (const d of days) {
    t.scheduled += d.scheduledMinutes; t.recorded += d.recordedMinutes; t.verified += d.verifiedMinutes;
    t.idle += d.idleMinutes; t.uncovered += d.uncoveredMinutes; t.completed += d.tasksCompleted; t.worked += d.tasksWorkedOn;
    t.durationOnly += d.durationOnlyMinutes;
  }
  return { ...t, occupancyPct: pct(t.verified, t.scheduled), loggedRatioPct: t.durationOnly > 0 ? pct(t.recorded, t.scheduled) : null };
}
