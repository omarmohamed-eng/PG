import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE, netWindows, scheduledSoFar, previousWorkday, totalMinutes, validateSchedule, breakRules } from '../src/lib/schedule.js';
import { computePersonDay, sumMetrics } from '../src/lib/metrics.js';
import { zonedToUtc, parseTimeOfDay, localDateOf, formatLocalTime, formatClock } from '../src/lib/time.js';

// the library still supports configured breaks; the product default has none
const S = { ...DEFAULT_SCHEDULE, breaks: [{ start: '13:00', minutes: 60 }] };
const at = (date: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number) as [number, number]; return zonedToUtc(date, h * 60 + m, S.timezone); };

describe('schedule', () => {
  it('default shift is 8 net hours Sunday–Thursday', () => {
    expect(totalMinutes(netWindows('2026-11-29', S))).toBe(480); // Sunday
    expect(totalMinutes(netWindows('2026-12-03', S))).toBe(480); // Thursday
    expect(netWindows('2026-11-27', S)).toEqual([]); // Friday
    expect(netWindows('2026-11-28', S)).toEqual([]); // Saturday
  });

  it('today counts elapsed scheduled time excluding the break', () => {
    const r = scheduledSoFar('2026-11-29', S, at('2026-11-29', '15:00'));
    expect(r.state).toBe('in_progress');
    expect(r.minutes).toBe(300); // 09–13 (240) + 14–15 (60)
    expect(scheduledSoFar('2026-11-29', S, at('2026-11-29', '13:30')).minutes).toBe(240);
  });

  it('before the shift, scheduled time is zero with a before_shift state', () => {
    const r = scheduledSoFar('2026-11-30', S, at('2026-11-30', '00:32'));
    expect(r).toMatchObject({ state: 'before_shift', minutes: 0, fullMinutes: 480 });
    expect(previousWorkday('2026-11-30', S)).toBe('2026-11-29');
    expect(previousWorkday('2026-11-29', S)).toBe('2026-11-26'); // Sunday -> Thursday
  });

  it('a completed day uses the full shift, or the as-of time if given', () => {
    expect(scheduledSoFar('2026-11-26', S, at('2026-11-30', '10:00')).minutes).toBe(480);
    expect(scheduledSoFar('2026-11-26', S, at('2026-11-30', '10:00'), at('2026-11-26', '11:00')).minutes).toBe(120);
    expect(scheduledSoFar('2026-12-01', S, at('2026-11-30', '10:00')).state).toBe('future');
  });

  it('validates editable shift settings', () => {
    expect(validateSchedule(S)).toEqual([]);
    expect(validateSchedule({ ...S, shiftEnd: '08:00' })).toContain('shift end must be after shift start');
    expect(validateSchedule({ ...S, breaks: [{ start: '19:00', minutes: 60 }] })).toContain('break must fall inside the shift');
  });
});

describe('occupancy', () => {
  it('225 verified minutes of 300 elapsed = 75%, union without double counting overlaps or breaks', () => {
    const d = '2026-11-29';
    const m = computePersonDay({
      date: d, schedule: S, nowMs: at(d, '15:00'), records: [], idle: [], completedTaskGids: [],
      sessions: [
        { taskGid: 'a', taskName: 'A', kind: 'timer', start: at(d, '09:00'), end: at(d, '10:30') },
        { taskGid: 'b', taskName: 'B', kind: 'manual', start: at(d, '10:00'), end: at(d, '11:00') },
        { taskGid: 'c', taskName: 'C', kind: 'timer', start: at(d, '11:30'), end: at(d, '13:30') },
        { taskGid: 'd', taskName: 'D', kind: 'timer', start: at(d, '14:00'), end: at(d, '14:15') },
      ],
    });
    expect(m.scheduledMinutes).toBe(300);
    expect(m.verifiedMinutes).toBe(225);
    expect(m.occupancyPct).toBe(75);
    expect(m.recordedMinutes).toBe(90 + 60 + 120 + 15);
    expect(m.tasksWorkedOn).toBe(4);
    expect(m.lastTask).toBe('D');
  });

  it('confirmed idle and uncovered time are separate', () => {
    const d = '2026-11-29';
    const m = computePersonDay({
      date: d, schedule: S, nowMs: at(d, '12:00'), records: [], completedTaskGids: ['x'],
      sessions: [{ taskGid: 'a', taskName: 'A', kind: 'timer', start: at(d, '09:00'), end: at(d, '10:00') }],
      idle: [{ start: at(d, '09:30'), end: at(d, '11:00') }],
    });
    expect(m.verifiedMinutes).toBe(60);
    expect(m.idleMinutes).toBe(60); // overlap with verified work not counted as idle
    expect(m.uncoveredMinutes).toBe(60);
    expect(m.tasksCompleted).toBe(1);
    expect(m.tasksWorkedOn).toBe(1);
  });

  it('duration-only records produce a labelled logged-time ratio, not occupancy', () => {
    const d = '2026-11-29';
    const m = computePersonDay({
      date: d, schedule: S, nowMs: at(d, '18:30'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 't', taskName: 'T', kind: 'asana_custom', minutes: 240, countable: true, interval: null }],
    });
    expect(m.occupancyPct).toBe(0);
    expect(m.loggedRatioApplicable).toBe(true);
    expect(m.loggedRatioPct).toBe(50);
  });
});

describe('several work spans on one record (ranges logged in comments)', () => {
  it('only the spans count as verified time; the gap between them stays uncovered', () => {
    const d = '2026-11-29';
    const m = computePersonDay({
      date: d, schedule: S, nowMs: at(d, '12:00'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 't', taskName: 'T', kind: 'asana_custom', minutes: 47, countable: true, interval: { start: at(d, '10:03'), end: at(d, '11:00') },
        intervals: [{ start: at(d, '10:03'), end: at(d, '10:20') }, { start: at(d, '10:30'), end: at(d, '11:00') }] }],
    });
    expect(m.verifiedMinutes).toBe(47);
    expect(m.recordedMinutes).toBe(47);
    expect(m.durationOnlyMinutes).toBe(0);
    expect(m.timeline?.verified.length).toBe(2);
    expect(m.lastVerifiedAt).toBe(at(d, '11:00'));
  });
});

describe('the day timeline', () => {
  const NB = DEFAULT_SCHEDULE; // product default: no fixed break
  it('has no fixed break: the whole shift is scheduled and unrecorded time is a "no data" gap', () => {
    const d = '2026-11-29';
    const m = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:30'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom', minutes: 60, countable: true, interval: { start: at(d, '12:30'), end: at(d, '13:30') } }] });
    expect(m.scheduledMinutes).toBe(540);
    expect(m.verifiedMinutes).toBe(60); // 13:00–13:30 is no longer cut out as a break
    expect(m.timeline?.gaps).toEqual([{ start: at(d, '09:00'), end: at(d, '12:30') }, { start: at(d, '13:30'), end: at(d, '18:00') }]);
    expect(m.uncoveredMinutes).toBe(480);
  });
  it('runs to midnight and keeps one segment per task, including work after the shift', () => {
    const d = '2026-11-29';
    const m = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:30'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom', minutes: 30, countable: true, interval: { start: at(d, '10:00'), end: at(d, '10:30') } },
        { taskGid: 'b', taskName: 'B', kind: 'asana_custom', minutes: 60, countable: true, interval: { start: at(d, '21:00'), end: at(d, '22:00') } }] });
    expect(m.timeline).toMatchObject({ start: at(d, '08:00'), shiftEnd: at(d, '18:00') });
    expect(m.timeline?.end).toBe(at('2026-11-30', '00:00'));
    expect(m.timeline?.segments.map((x) => [x.taskGid, x.taskName, x.start, x.end])).toEqual([['a', 'A', at(d, '10:00'), at(d, '10:30')], ['b', 'B', at(d, '21:00'), at(d, '22:00')]]);
    expect(m.verifiedMinutes).toBe(30); // occupancy stays a share of the shift
    expect(m.recordedMinutes).toBe(90);
  });
  it('measures the day against the 8 hour target: expected so far ("till now") and what is left', () => {
    const d = '2026-11-29';
    const rec = [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom' as const, minutes: 150, countable: true, interval: null }];
    const noon = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '12:00'), sessions: [], idle: [], completedTaskGids: [], records: rec });
    expect(noon).toMatchObject({ targetMinutes: 480, expectedSoFarMinutes: 180, recordedMinutes: 150, tillNowPct: 83.3, ofTargetPct: 31.3, remainingMinutes: 330 });
    const night = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records: rec });
    expect(night).toMatchObject({ expectedSoFarMinutes: 480, tillNowPct: 31.3, remainingMinutes: 330 }); // never expects more than the target
    const friday = computePersonDay({ date: '2026-11-27', schedule: NB, nowMs: at(d, '12:00'), sessions: [], idle: [], completedTaskGids: [], records: [] });
    expect(friday).toMatchObject({ targetMinutes: 0, expectedSoFarMinutes: 0, remainingMinutes: 0, tillNowPct: null });
    expect(computePersonDay({ date: d, schedule: { ...NB, targetMinutes: 360 }, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records: rec })).toMatchObject({ targetMinutes: 360, remainingMinutes: 210 });
  });
  it('a recorded break is its own purple span: counted and timed, taken out of "no data", never work and never idle', () => {
    const d = '2026-11-29';
    const m = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom', minutes: 60, countable: true, interval: { start: at(d, '09:00'), end: at(d, '10:00') } }],
      breaks: [{ start: at(d, '10:00'), end: at(d, '11:00') }, { start: at(d, '15:30'), end: at(d, '15:45') }] });
    // the day's break is one hour, in as many parts as they like: the part that takes it past the hour is marked
    expect(m).toMatchObject({ breakMinutes: 75, breakCount: 2, breakAllowanceMinutes: 60, breakOverMinutes: 15, breakEarly: 0, breakLate: 0, recordedMinutes: 60, idleMinutes: 0, targetMinutes: 480 });
    expect(m.timeline?.breaks).toEqual([{ start: at(d, '10:00'), end: at(d, '11:00') }, { start: at(d, '15:30'), end: at(d, '15:45'), over: true }]);
    expect(m.timeline?.gaps).toEqual([{ start: at(d, '11:00'), end: at(d, '15:30') }, { start: at(d, '15:45'), end: at(d, '18:00') }]);
    expect(sumMetrics([m])).toMatchObject({ breakMinutes: 75, breakCount: 2, breakOverMinutes: 15, breakViolations: 1 });
  });
  it('the break is an hour a day, not before 10:00 AM and back by 4:05 PM (all three can be changed in Settings)', () => {
    const d = '2026-11-29';
    expect(breakRules(NB)).toEqual({ allowance: 60, notBefore: 600, backBy: 965 });
    const day = (breaks: [string, string][], schedule = NB) => computePersonDay({ date: d, schedule, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records: [],
      breaks: breaks.map(([a, b]) => ({ start: at(d, a), end: at(d, b) })) });
    // three parts adding up to exactly the hour, inside the window: nothing to say
    const fine = day([['10:00', '10:20'], ['13:00', '13:30'], ['15:55', '16:05']]);
    expect(fine).toMatchObject({ breakMinutes: 60, breakCount: 3, breakOverMinutes: 0, breakEarly: 0, breakLate: 0 });
    expect(fine.timeline?.breaks.some((b) => b.early || b.late || b.over)).toBe(false);
    // out before ten, and back after 4:05
    const bad = day([['09:40', '10:10'], ['15:50', '16:06']]);
    expect(bad).toMatchObject({ breakMinutes: 46, breakOverMinutes: 0, breakEarly: 1, breakLate: 1 });
    expect(bad.timeline?.breaks).toEqual([{ start: at(d, '09:40'), end: at(d, '10:10'), early: true }, { start: at(d, '15:50'), end: at(d, '16:06'), late: true }]);
    expect(sumMetrics([bad]).breakViolations).toBe(2);
    // another company rule: 30 minutes, from 12:00, back by 3:00 PM
    const strict = { ...NB, breakAllowanceMinutes: 30, breakNotBefore: '12:00', breakBackBy: '15:00' };
    expect(breakRules(strict)).toEqual({ allowance: 30, notBefore: 720, backBy: 900 });
    expect(day([['11:50', '12:30']], strict)).toMatchObject({ breakOverMinutes: 10, breakEarly: 1, breakLate: 0 });
  });
  it('the day bar always runs from 8:00 AM to midnight; work before that is counted, kept off the bar and named under it', () => {
    const d = '2026-11-29';
    const rec = (gid: string, a: string, b: string) => ({ taskGid: gid, taskName: gid, kind: 'asana_custom' as const, minutes: Math.round((at(d, b) - at(d, a)) / 60000), countable: true, interval: { start: at(d, a), end: at(d, b) } });
    const day = (records: ReturnType<typeof rec>[]) => computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records });
    // nothing early: 8:00 AM, an hour before the shift
    expect(day([rec('a', '10:00', '11:00')]).timeline).toMatchObject({ start: at(d, '08:00'), end: at(d, '24:00'), beforeStartMinutes: 0 });
    // logged at 12:10 AM, and from 7:30: the bar does not stretch back to midnight for it
    const m = day([rec('n', '00:10', '00:40'), rec('e', '07:30', '08:30'), rec('a', '10:00', '11:00')]);
    expect(m.timeline).toMatchObject({ start: at(d, '08:00'), beforeStartMinutes: 60 });
    expect(m.timeline?.segments.map((x) => x.taskGid)).toEqual(['e', 'a']); // the one wholly before 8:00 is not on the bar
    expect(m.recordedMinutes).toBe(150); // and all of it is still counted
    // a shift that itself starts earlier is shown from its own start
    expect(computePersonDay({ date: d, schedule: { ...NB, shiftStart: '07:00' }, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records: [] }).timeline?.start).toBe(at(d, '07:00'));
  });
  describe('idle time: shift time with no task and no break', () => {
    const d = '2026-11-29';
    const rec = (gid: string, a: string, b: string) => ({ taskGid: gid, taskName: `Task ${gid}`, kind: 'asana_custom' as const, minutes: Math.round((at(d, b) - at(d, a)) / 60000), countable: true, interval: { start: at(d, a), end: at(d, b) } });
    const day = (now: string, o: Partial<Parameters<typeof computePersonDay>[0]> = {}) => computePersonDay({ date: d, schedule: NB, nowMs: at(d, now), sessions: [], idle: [], completedTaskGids: [], records: [], ...o });
    it('the total is what has passed of the shift, less the work and less the recorded breaks', () => {
      // 9:00 → 3:00 PM is six hours; two hours of tasks and an hour of break leave three
      const m = day('15:00', { records: [rec('a', '09:00', '10:00'), rec('b', '11:00', '12:00')], breaks: [{ start: at(d, '12:00'), end: at(d, '13:00') }] });
      expect(m.idleTotalMinutes).toBe(180);
      // back from the break at 1:00 PM and nothing since: idle for two hours, counted from the break — not from the last task
      expect(m.idleNow).toEqual({ state: 'idle', minutes: 120, since: at(d, '13:00'), after: 'break', taskName: null });
      expect(sumMetrics([m]).idleTotal).toBe(180);
    });
    it('right now: counted from the end of the last task, to the minute', () => {
      const m = day('15:00', { records: [rec('a', '14:00', '14:50')] });
      expect(m.idleNow).toEqual({ state: 'idle', minutes: 10, since: at(d, '14:50'), after: 'task', taskName: 'Task a' });
      expect(m.idleTotalMinutes).toBe(310); // six hours less the fifty minutes
      // nothing at all yet: idle since the shift began
      expect(day('09:40').idleNow).toEqual({ state: 'idle', minutes: 40, since: at(d, '09:00'), after: 'shift_start', taskName: null });
    });
    it('someone on a break, or on a task that is in progress, is not idle', () => {
      expect(day('12:30', { breaks: [{ start: at(d, '12:00'), end: at(d, '13:00') }] }).idleNow).toEqual({ state: 'on_break', since: at(d, '12:00'), until: at(d, '13:00') });
      const working = day('15:00', { records: [rec('a', '09:00', '10:00')], planned: [{ taskGid: 'p', taskName: 'In progress', start: at(d, '14:30'), minutes: 60 }] });
      expect(working.idleNow).toEqual({ state: 'working', taskName: 'In progress', since: at(d, '14:30') });
      expect(working.idleTotalMinutes).toBe(270); // 10:00 → 2:30 PM; the half hour on the task in progress is not idle
      // in progress, but long past its estimate and the allowance (60 min + 25 %): idle again from there
      const stale = day('15:00', { planned: [{ taskGid: 'p', taskName: 'In progress', start: at(d, '12:00'), minutes: 60 }] });
      expect(stale.idleNow).toEqual({ state: 'idle', minutes: 105, since: at(d, '13:15'), after: 'estimate_end', taskName: 'In progress' });
    });
    it('time with a Total but no usable Start and End is work too: it comes off the total', () => {
      const m = day('15:00', { records: [rec('a', '09:00', '10:00'), { taskGid: 'x', taskName: 'No times', kind: 'asana_custom', minutes: 90, countable: true, interval: null }] });
      expect(m.idleTotalMinutes).toBe(210); // five hours with nothing placed, less the ninety minutes
    });
    it('a finished day is the whole shift; after hours, before the shift, on leave and on days off nobody is idle', () => {
      const full = [rec('a', '09:00', '13:00'), rec('b', '14:00', '18:00')];
      expect(day('23:00', { records: full })).toMatchObject({ idleTotalMinutes: 60, idleNow: null }); // nine hours, eight worked, no break recorded
      expect(day('23:00', { records: full, breaks: [{ start: at(d, '13:00'), end: at(d, '14:00') }] }).idleTotalMinutes).toBe(0);
      expect(day('08:00')).toMatchObject({ idleTotalMinutes: 0, idleNow: null });
      expect(day('15:00', { onLeave: true })).toMatchObject({ idleTotalMinutes: 0, idleNow: null });
      expect(computePersonDay({ date: '2026-11-28', schedule: NB, nowMs: at('2026-11-28', '15:00'), sessions: [], idle: [], completedTaskGids: [], records: [] })).toMatchObject({ idleTotalMinutes: 0, idleNow: null }); // a Saturday
    });
  });
  it('a day on leave has no target and nothing left to do; work logged anyway is still recorded', () => {
    const d = '2026-11-29';
    const off = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], records: [], onLeave: true });
    expect(off).toMatchObject({ onLeave: true, dayState: 'leave', targetMinutes: 0, expectedSoFarMinutes: 0, remainingMinutes: 0, uncoveredMinutes: 0, tillNowPct: null, ofTargetPct: null });
    expect(off.timeline?.gaps).toEqual([]);
    const some = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:00'), sessions: [], idle: [], completedTaskGids: [], onLeave: true,
      records: [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom', minutes: 30, countable: true, interval: { start: at(d, '10:00'), end: at(d, '10:30') } }] });
    expect(some).toMatchObject({ recordedMinutes: 30, targetMinutes: 0, remainingMinutes: 0 });
    const week = sumMetrics([off, computePersonDay({ date: '2026-11-30', schedule: NB, nowMs: at('2026-11-30', '23:00'), sessions: [], idle: [], completedTaskGids: [], records: [] })]);
    expect(week).toMatchObject({ target: 480, remaining: 480, leaveDays: 1 });
  });
  it('a Start→End far longer than the Total is only a window the work fell in: recorded, not verified', () => {
    const d = '2026-11-29';
    const m = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '23:30'), sessions: [], idle: [], completedTaskGids: [],
      records: [{ taskGid: 'a', taskName: 'A', kind: 'asana_custom', minutes: 83, countable: true, interval: null, window: { start: at(d, '14:03'), end: at(d, '17:44') } }] });
    expect(m.recordedMinutes).toBe(83);
    expect(m.verifiedMinutes).toBe(0);
    expect(m.durationOnlyMinutes).toBe(83);
    expect(m.timeline?.segments).toEqual([{ start: at(d, '14:03'), end: at(d, '17:44'), taskGid: 'a', taskName: 'A', kind: 'asana_custom', loose: 83 }]);
  });
  it('a task in progress is a planned block of its estimated time from its Start; it is not counted as work', () => {
    const d = '2026-11-29';
    const m = computePersonDay({ date: d, schedule: NB, nowMs: at(d, '11:00'), sessions: [], idle: [], completedTaskGids: [], records: [],
      planned: [{ taskGid: 'p', taskName: 'P', start: at(d, '10:30'), minutes: 90 }, { taskGid: 'q', taskName: 'Q', start: null, minutes: 30 }] });
    expect(m.timeline?.planned).toEqual([{ taskGid: 'p', taskName: 'P', start: at(d, '10:30'), end: at(d, '12:00'), minutes: 90 }]);
    expect(m.inProgress).toEqual([{ taskGid: 'p', taskName: 'P', start: at(d, '10:30'), minutes: 90 }, { taskGid: 'q', taskName: 'Q', start: null, minutes: 30 }]);
    expect(m.verifiedMinutes).toBe(0);
    expect(m.recordedMinutes).toBe(0);
  });
});

describe('times are shown on the 12-hour clock with AM/PM', () => {
  it('formats local times', () => {
    expect(formatLocalTime(at('2026-11-29', '16:40'), S.timezone)).toBe('4:40 PM');
    expect(formatLocalTime(at('2026-11-29', '09:05'), S.timezone)).toBe('9:05 AM');
    expect(formatLocalTime(at('2026-11-29', '12:00'), S.timezone)).toBe('12:00 PM');
    expect(formatLocalTime(at('2026-11-29', '00:00'), S.timezone)).toBe('12:00 AM');
    expect(formatClock(1000)).toBe('4:40 PM');
    expect(formatClock(1440)).toBe('12:00 AM');
  });
});

describe('time of day', () => {
  it('parses Asana time-only values', () => {
    expect(parseTimeOfDay('3:55 PM')).toMatchObject({ status: 'ok', value: { minutes: 15 * 60 + 55, date: null } });
    expect(parseTimeOfDay('12:10 AM')).toMatchObject({ value: { minutes: 10 } });
    expect(parseTimeOfDay('12:10 PM')).toMatchObject({ value: { minutes: 12 * 60 + 10 } });
    expect(parseTimeOfDay('٣:٥٥ م')).toMatchObject({ value: { minutes: 15 * 60 + 55 } });
    expect(parseTimeOfDay('10:00')).toMatchObject({ value: { minutes: 600 } });
    expect(parseTimeOfDay('25:00').status).toBe('invalid');
    // typed with stray spaces (real values): "12 :30 ", "4 : 45", "10 : 10 AM", "8: 00 AM"
    expect(parseTimeOfDay('12 :30 ')).toMatchObject({ status: 'ok', value: { minutes: 750 } });
    expect(parseTimeOfDay('4 : 45')).toMatchObject({ status: 'ok', value: { minutes: 285, explicit: false } });
    expect(parseTimeOfDay('10 : 10 AM ')).toMatchObject({ status: 'ok', value: { minutes: 610, explicit: true } });
    expect(parseTimeOfDay('8: 00 AM')).toMatchObject({ value: { minutes: 480 } });
    expect(parseTimeOfDay('15:55')).toMatchObject({ value: { minutes: 955, explicit: true } });
    // more slips from real data: ";" for ":", one-digit minutes, a named time zone
    expect(parseTimeOfDay('12;53')).toMatchObject({ status: 'ok', value: { minutes: 773 } });
    expect(parseTimeOfDay('9:7')).toMatchObject({ status: 'ok', value: { minutes: 547 } });
    expect(parseTimeOfDay('10:00 am ksa time')).toMatchObject({ status: 'ok', value: { minutes: 600, zone: 'Asia/Riyadh' } });
    expect(parseTimeOfDay('12:30 KSA TIME')).toMatchObject({ status: 'ok', value: { minutes: 750, zone: 'Asia/Riyadh' } });
    expect(parseTimeOfDay('10 ksa time')).toMatchObject({ status: 'ok', value: { minutes: 600, zone: 'Asia/Riyadh' } });
    expect(parseTimeOfDay('Across the whole day').status).toBe('invalid');
    expect(parseTimeOfDay('').status).toBe('blank');
    expect(parseTimeOfDay('2026-11-29T12:55:00Z')).toMatchObject({ value: { minutes: 15 * 60 + 55, date: '2026-11-29' } });
  });
  it('converts Riyadh wall time', () => {
    expect(new Date(at('2026-11-29', '15:55')).toISOString()).toBe('2026-11-29T12:55:00.000Z');
    expect(localDateOf(Date.parse('2026-11-29T21:30:00Z'), 'Asia/Riyadh')).toBe('2026-11-30');
  });
});
