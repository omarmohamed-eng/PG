import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE, netWindows, scheduledSoFar, previousWorkday, totalMinutes, validateSchedule } from '../src/lib/schedule.js';
import { computePersonDay } from '../src/lib/metrics.js';
import { zonedToUtc, parseTimeOfDay, localDateOf } from '../src/lib/time.js';

const S = DEFAULT_SCHEDULE;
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

describe('time of day', () => {
  it('parses Asana time-only values', () => {
    expect(parseTimeOfDay('3:55 PM')).toMatchObject({ status: 'ok', value: { minutes: 15 * 60 + 55, date: null } });
    expect(parseTimeOfDay('12:10 AM')).toMatchObject({ value: { minutes: 10 } });
    expect(parseTimeOfDay('12:10 PM')).toMatchObject({ value: { minutes: 12 * 60 + 10 } });
    expect(parseTimeOfDay('٣:٥٥ م')).toMatchObject({ value: { minutes: 15 * 60 + 55 } });
    expect(parseTimeOfDay('10:00')).toMatchObject({ value: { minutes: 600 } });
    expect(parseTimeOfDay('25:00').status).toBe('invalid');
    expect(parseTimeOfDay('').status).toBe('blank');
    expect(parseTimeOfDay('2026-11-29T12:55:00Z')).toMatchObject({ value: { minutes: 15 * 60 + 55, date: '2026-11-29' } });
  });
  it('converts Riyadh wall time', () => {
    expect(new Date(at('2026-11-29', '15:55')).toISOString()).toBe('2026-11-29T12:55:00.000Z');
    expect(localDateOf(Date.parse('2026-11-29T21:30:00Z'), 'Asia/Riyadh')).toBe('2026-11-30');
  });
});
