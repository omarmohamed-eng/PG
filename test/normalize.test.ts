import { describe, expect, it } from 'vitest';
import { buildTimeRecords, verifyProjectFields, type AsanaTaskData } from '../src/asana/normalize.js';
import { FIELD_GIDS } from '../src/asana/defaults.js';
import { effectiveProjects, loadFixture, nativeFor, projectsMap, storiesFor } from './helpers/fixture.js';

const doc = loadFixture();
const byGid = (gid: string) => doc.tasks.find((t) => t.gid === gid) as AsanaTaskData;
function build(gid: string, projects = projectsMap()) {
  const t = byGid(gid);
  return buildTimeRecords(t, { projects, effectiveProjectGids: effectiveProjects(doc, t), stories: storiesFor(doc, gid), native: nativeFor(doc, gid), timezone: 'Asia/Riyadh' });
}
const custom = (gid: string, projects = projectsMap()) => build(gid, projects).find((r) => r.kind === 'asana_custom');

describe('acceptance: time import bug (29 Nov 2026)', () => {
  it('1220718539442545 Raha | Update Journey Steps: "2h " = 120 min, 3:55 PM–6:02 PM', () => {
    const r = custom('1220718539442545');
    expect(r).toMatchObject({
      rawTotal: '2h ', durationMinutes: 120, rawStart: '3:55 PM', rawEnd: '6:02 PM', intervalMinutes: 127, discrepancyMinutes: 7,
      fieldGid: FIELD_GIDS.dataTotalTime, projectGid: '1203264719876738', personGid: '1209100000000001', workDate: '2026-11-29', countable: true, reasonCode: 'ok',
      attributionSource: 'task_owner', dateSource: 'field_change_story',
    });
    expect(new Date(r?.startAt as number).toISOString()).toBe('2026-11-29T12:55:00.000Z');
    expect(new Date(r?.endAt as number).toISOString()).toBe('2026-11-29T15:02:00.000Z');
    // Yammak's similarly named "Total time" is blank on this task; it must not zero the record
    expect(r?.details.candidates).toEqual([
      { project: '1210182543396088', projectName: 'Yammak', fieldGid: FIELD_GIDS.yammakTotalTime, raw: null, present: true },
      { project: '1203264719876738', projectName: 'Data Tasks', fieldGid: FIELD_GIDS.dataTotalTime, raw: '2h ', present: true },
    ]);
    expect(r?.details.fellBackFromProject).toBe('1210182543396088');
  });

  it('1220774158083277 Raha | Weekly Report: "1h 30m" = 90 min, 1:27 PM–3:35 PM, discrepancy preserved', () => {
    const r = custom('1220774158083277');
    expect(r).toMatchObject({ rawTotal: '1h 30m', durationMinutes: 90, rawStart: '1:27 PM', rawEnd: '3:35 PM', intervalMinutes: 128, discrepancyMinutes: 38, fieldGid: FIELD_GIDS.dataTotalTime, countable: true });
  });

  it('the old name-based lookup would have picked the blank field (regression guard)', () => {
    const t = byGid('1220718539442545');
    const byName = t.custom_fields?.find((f) => f.name?.toLowerCase() === 'total time');
    expect(byName?.gid).toBe(FIELD_GIDS.yammakTotalTime);
    expect(byName?.text_value).toBeNull();
  });
});

describe('record rules', () => {
  it('parses Arabic totals and builds an interval from time-only start/end', () => {
    expect(custom('1209200000000003')).toMatchObject({ durationMinutes: 90, intervalMinutes: 90, discrepancyMinutes: 0, countable: true });
  });
  it('blank Total time on a completed task is not countable and says why', () => {
    expect(custom('1209200000000004')).toMatchObject({ parseStatus: 'blank', countable: false, reasonCode: 'blank_total' });
  });
  it('invalid Total time keeps the raw value', () => {
    expect(custom('1209200000000006')).toMatchObject({ rawTotal: 'a while', parseStatus: 'invalid', countable: false, reasonCode: 'invalid_total' });
  });
  it('time entered by someone else is counted for the task owner, and who entered it is kept', () => {
    const r = custom('1209200000000005');
    expect(r).toMatchObject({ durationMinutes: 195, personGid: '1209100000000003', ownerGid: '1209100000000003', countable: true, startAt: null, attributionSource: 'task_owner' });
    expect(r?.details).toMatchObject({ enteredByGid: '1209100000000002', enteredByOther: true });
  });
  it('a value Asana has no change record for is counted for the owner on the day the task was completed, labelled', () => {
    expect(custom('1209200000000007')).toMatchObject({ durationMinutes: 45, countable: true, reasonCode: 'ok', dateSource: 'completed_day', workDate: '2026-11-26', personGid: '1209100000000001' });
    expect(custom('1209200000000007')?.details.dateFromCompletion).toBe(true);
  });
  it('the completed-date fallback is opt-in per project and labelled', () => {
    const projects = projectsMap();
    const dt = projects.get('1203264719876738');
    if (dt) dt.options = { attributionFallback: 'assignee', dateFallback: 'completed_at' };
    expect(custom('1209200000000007', projects)).toMatchObject({ countable: true, attributionSource: 'task_owner', dateSource: 'completed_at_fallback', workDate: '2026-11-26' });
  });
  it('nested subtasks inherit project scope from ancestors', () => {
    expect(custom('1209200000001111')).toMatchObject({ durationMinutes: 60, projectGid: '1210182543396088', fieldGid: FIELD_GIDS.yammakTotalTime, intervalMinutes: 60, countable: true });
  });
  it('both fields filled with different values the same day -> one entry with the latest value, conflict flagged', () => {
    const r = custom('1209200000000012');
    expect(build('1209200000000012').filter((x) => x.kind === 'asana_custom')).toHaveLength(1);
    expect(r).toMatchObject({ rawTotal: '2h', durationMinutes: 120, projectGid: '1203264719876738' });
    expect(r?.details.fieldConflict).toBe(true);
  });
  it('imports dated, attributed native time entries', () => {
    const native = build('1209200000000011').filter((r) => r.kind === 'asana_native');
    expect(native).toHaveLength(2);
    expect(native.map((n) => [n.personGid, n.durationMinutes, n.workDate, n.countable])).toEqual([
      ['1209100000000004', 45, '2026-11-29', true], ['1209100000000005', 30, '2026-11-29', true],
    ]);
  });
  it('disabled projects produce no records', () => {
    const projects = projectsMap();
    for (const p of projects.values()) p.enabled = false;
    expect(build('1220718539442545', projects)).toEqual([]);
  });
  it('record keys are stable so reprocessing cannot double count', () => {
    expect(build('1220718539442545').map((r) => r.recordKey)).toEqual(build('1220718539442545').map((r) => r.recordKey));
  });
});

describe('entries from the change history (real case: Modakkir | Budget Media Plan)', () => {
  const D = '1203264719876738'; const M = '1203188819652269';
  const TT = FIELD_GIDS.dataTotalTime; const TY = FIELD_GIDS.yammakTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  projects.set(M, { ...(projects.get('1210182543396088') as NonNullable<ReturnType<typeof projects.get>>), gid: M, name: 'Moddakir', priority: 50, teamSlug: null });
  const task: AsanaTaskData = { gid: '1220874034735560', name: 'Modakkir | Budget Media Plan', assignee: { gid: 'assem' }, completed: false,
    memberships: [{ project: { gid: D } }, { project: { gid: M } }],
    custom_fields: [{ gid: ST, type: 'text', text_value: '12:00 PM' }, { gid: EN, type: 'text', text_value: '12:54 PM' }, { gid: TY, type: 'text', text_value: '75' }, { gid: TT, type: 'text', text_value: '54  mins' }] };
  const st = (gid: string, field: string, by: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: by, createdByName: by, createdAt: Date.parse(at), newValue: v });
  const stories = [
    st('1', EN, 'assem', '2026-11-24T16:16:15Z', '6:15'), st('2', TT, 'assem', '2026-11-24T16:16:19Z', '1h 15m'),
    st('3', ST, 'samaa', '2026-11-29T08:10:37Z', '5:00 pm'), st('4', TY, 'omar', '2026-11-29T08:11:11Z', '75'), st('5', EN, 'omar', '2026-11-29T08:11:21Z', '6:15 pm'),
    st('6', TT, 'assem', '2026-11-30T09:47:35Z', null), st('7', EN, 'assem', '2026-11-30T09:47:36Z', null), st('8', ST, 'assem', '2026-11-30T09:48:15Z', null),
    st('9', ST, 'assem', '2026-11-30T10:02:45Z', '12:02 Pm'), st('10', ST, 'assem', '2026-11-30T10:23:31Z', '12:00 PM'), st('11', EN, 'assem', '2026-11-30T10:54:49Z', '12:54 PM'), st('12', TT, 'assem', '2026-11-30T10:55:06Z', '54  mins'),
  ];
  const rows = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories, native: [], timezone: 'Africa/Cairo' }).sort((a, b) => (a.workDate ?? '').localeCompare(b.workDate ?? ''));

  it('a reused task keeps one entry per day for its owner; another person’s later edit is a correction, not new work', () => {
    expect(rows.map((r) => [r.workDate, r.personGid, r.rawTotal, r.durationMinutes, r.countable, r.isCurrent])).toEqual([
      ['2026-11-24', 'assem', '75', 75, true, false], // "1h 15m" by Assem, rewritten as "75" by Omar on the 29th: same work, same day
      ['2026-11-30', 'assem', '54  mins', 54, true, true], // cleared and refilled by the owner: new work
    ]);
    expect(rows[0]?.details).toMatchObject({ correctedBy: 'omar', enteredByGid: 'assem' });
    expect(new Set(rows.map((r) => r.recordKey)).size).toBe(2);
  });
  it('uses the Start/End values as they stood on that day', () => {
    expect(rows[1]).toMatchObject({ rawStart: '12:00 PM', rawEnd: '12:54 PM', intervalMinutes: 54, discrepancyMinutes: 0 });
    expect(rows[0]).toMatchObject({ rawStart: null, rawEnd: '6:15', intervalMinutes: null }); // only an End was set on the 24th
  });
  it('several edits by one person on one day count once, with the last value', () => {
    const more = [...stories, st('13', TT, 'assem', '2026-11-30T11:30:00Z', '1h')];
    const r = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories: more, native: [], timezone: 'Africa/Cairo' }).filter((x) => x.workDate === '2026-11-30');
    expect(r).toHaveLength(1);
    expect(r[0]?.durationMinutes).toBe(60);
  });
  it('both projects’ fields filled on one day are counted once, for the owner', () => {
    const both = [st('a', TT, 'omar', '2026-11-29T08:00:00Z', '1h'), st('b', TY, 'omar', '2026-11-29T08:01:00Z', '2h')];
    const r = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories: both, native: [], timezone: 'Africa/Cairo' });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fieldGid: TY, durationMinutes: 120, personGid: 'assem' });
    expect(r[0]?.details.fieldConflict).toBe(true);
  });
  it('a value cleared by the end of the day leaves no entry for that day', () => {
    const cleared = [st('a', TT, 'omar', '2026-11-29T08:00:00Z', '1h'), st('b', TT, 'omar', '2026-11-29T09:00:00Z', null)];
    const t2 = { ...task, custom_fields: [] };
    expect(buildTimeRecords(t2, { projects, effectiveProjectGids: [D, M], stories: cleared, native: [], timezone: 'Africa/Cairo' }).filter((x) => x.countable)).toEqual([]);
  });
  it('the owner writing again on a later day without clearing is a new entry, flagged for review', () => {
    const again = [st('a', TT, 'assem', '2026-11-29T08:00:00Z', '1h'), st('b', TT, 'assem', '2026-11-30T08:00:00Z', '30m')];
    const r = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories: again, native: [], timezone: 'Africa/Cairo' });
    expect(r.map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-11-29', 60], ['2026-11-30', 30]]);
    expect(r[1]?.details.possibleCorrection).toBe(true);
  });
  it('the same value copied into the task\'s other Total field on a later day is a copy, not new work', () => {
    const base = { gid: '1221000000000001', name: 'Raha | Broad competitor analysis', assignee: { gid: 'assem' }, memberships: [{ project: { gid: D } }, { project: { gid: M } }] };
    const opts = { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] };
    // counted on 1 Dec from the team board's field; at 12:34 AM on 2 Dec the owner fills the brand project's field with the same 26 minutes
    const copied = [st('a', ST, 'assem', '2026-12-01T08:59:00Z', '10:59 AM'), st('b', EN, 'assem', '2026-12-01T09:30:58Z', '11:25 AM'), st('c', TT, 'samaa', '2026-12-01T10:21:40Z', '26 Mins'), st('d', TY, 'assem', '2026-12-01T22:34:30Z', '26 Mins')];
    const one = buildTimeRecords({ ...base, completed: true, completed_at: '2026-12-01T09:32:00Z', custom_fields: [] }, { ...opts, stories: copied }).filter((x) => x.countable);
    expect(one.map((x) => [x.workDate, x.durationMinutes, x.dateSource])).toEqual([['2026-12-01', 26, 'field_change_story']]); // once, on its own day
    // a value nobody is recorded typing (the creator filled it), completed on 30 Nov; the copy made on 2 Dec does not move it
    const cf = [{ gid: TT, type: 'text', text_value: '8 mins' }, { gid: TY, type: 'text', text_value: '8 mins' }, { gid: ST, type: 'text', text_value: '4:12 PM' }, { gid: EN, type: 'text', text_value: '4:20 PM' }];
    const moved = buildTimeRecords({ ...base, completed: true, completed_at: '2026-11-30T14:30:00Z', custom_fields: cf } as AsanaTaskData, { ...opts, stories: [st('d', TY, 'omar', '2026-12-01T22:34:24Z', '8 mins')] }).filter((x) => x.countable);
    expect(moved.map((x) => [x.workDate, x.durationMinutes, x.dateSource])).toEqual([['2026-11-30', 8, 'completed_day']]);
    expect(new Date(moved[0]?.startAt as number).toISOString()).toBe('2026-11-30T14:12:00.000Z');
    // a different number in the other field is not a copy: it is handled as before (here: the owner writing again on a later day)
    const other = [...copied.slice(0, 3), st('d', TY, 'assem', '2026-12-02T13:00:00Z', '40 Mins')];
    expect(buildTimeRecords({ ...base, completed: true, completed_at: '2026-12-01T09:32:00Z', custom_fields: [] }, { ...opts, stories: other }).filter((x) => x.countable).map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-12-01', 26], ['2026-12-02', 40]]);
  });
  it('a copy prepared for the next day, filled in by mistake and emptied again the same day, has nothing to report', () => {
    // real case: tomorrow's copy of a daily task got today's Start, End and Total in a bulk edit at 9:26, and was emptied
    // at 10:01. It showed up as "Total time is empty — write the real time in Asana" for today, with the erased times.
    const copy = { gid: '1221231675178278', name: 'Moddakir | Check The Daily Spend', assignee: { gid: 'assem' }, memberships: [{ project: { gid: D } }, { project: { gid: M } }], completed: false,
      due_on: '2026-12-08', created_at: '2026-12-07T07:21:00Z', custom_fields: [{ gid: ST, type: 'text', text_value: null }, { gid: EN, type: 'text', text_value: null }, { gid: TT, type: 'text', text_value: null }] } as AsanaTaskData;
    const history = [st('a', ST, 'samaa', '2026-12-07T07:26:47Z', '9:20 AM'), st('b', EN, 'samaa', '2026-12-07T07:26:47Z', '9:21 AM'), st('c', TT, 'samaa', '2026-12-07T07:26:47Z', '1 Mins'),
      st('d', ST, 'samaa', '2026-12-07T08:01:22Z', null), st('e', TT, 'samaa', '2026-12-07T08:01:28Z', null), st('f', EN, 'samaa', '2026-12-07T08:01:32Z', null)];
    const r = buildTimeRecords(copy, { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4, 5, 6], stories: history });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ workDate: null, rawStart: null, rawEnd: null, rawTotal: null, countable: false, reasonCode: 'blank_total' }); // just an empty open task
    // Start and End typed and left there, Total never filled: that day is still reported, as before
    const left = history.slice(0, 2);
    expect(buildTimeRecords({ ...copy, due_on: '2026-12-07', custom_fields: [{ gid: ST, type: 'text', text_value: '9:20 AM' }, { gid: EN, type: 'text', text_value: '9:21 AM' }, { gid: TT, type: 'text', text_value: null }] } as AsanaTaskData,
      { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4, 5, 6], stories: left })[0]).toMatchObject({ workDate: '2026-12-07', rawStart: '9:20 AM', rawEnd: '9:21 AM', countable: false });
  });
  it('the date on the task decides: time typed days later is counted on the task\'s due date', () => {
    // real case: due and done on Thursday 3 Dec (Start 9:20 AM and End 6:28 PM typed that day, task completed at 6:26 PM);
    // the reviewer typed the Total on Sunday morning. It is Thursday's work, not Sunday's.
    const base = { gid: '1221101031572837', name: 'Yammak l 3rd booking AR content', assignee: { gid: 'assem' }, memberships: [{ project: { gid: D } }, { project: { gid: M } }], completed: true, completed_at: '2026-12-03T16:26:00Z',
      custom_fields: [{ gid: ST, type: 'text', text_value: '9:20 AM' }, { gid: EN, type: 'text', text_value: '6:28 PM' }, { gid: TY, type: 'text', text_value: '120 Mins' }] } as AsanaTaskData;
    const typed = [st('a', ST, 'assem', '2026-12-03T15:16:02Z', '9:20 AM'), st('b', EN, 'assem', '2026-12-03T16:26:21Z', '6:28 PM '), st('c', EN, 'samaa', '2026-12-06T07:18:28Z', '6:28 PM'), st('d', TY, 'samaa', '2026-12-06T07:33:59Z', '120 Mins')];
    const opts = { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4], stories: typed };
    const r = buildTimeRecords({ ...base, due_on: '2026-12-03' }, opts);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ workDate: '2026-12-03', dateSource: 'due_date', durationMinutes: 120, countable: true, personGid: 'assem' });
    expect([new Date(r[0]?.startAt as number).toISOString(), new Date(r[0]?.endAt as number).toISOString()]).toEqual(['2026-12-03T07:20:00.000Z', '2026-12-03T16:28:00.000Z']);
    expect(r[0]?.details.dateFromDue).toBe(true);
    // no due date on the task: the day the time was typed, as before
    expect(buildTimeRecords(base, opts)[0]).toMatchObject({ workDate: '2026-12-06', dateSource: 'field_change_story' });
    // the owner's rule has no exceptions: a due date still ahead puts the work on that coming day (it is not today's) …
    expect(buildTimeRecords({ ...base, due_on: '2026-12-08' }, opts)[0]).toMatchObject({ workDate: '2026-12-08', dateSource: 'due_date', details: { evidenceDay: '2026-12-06' } });
    // … and one long past puts it on that old day (a task really done later must have its due date changed in Asana)
    expect(buildTimeRecords({ ...base, due_on: '2026-11-20' }, opts)[0]).toMatchObject({ workDate: '2026-11-20', dateSource: 'due_date' });
    // a value Asana has no story for (filled in by the task's creator), task ticked on Sunday, due Thursday: Thursday too
    const cf = [{ gid: ST, type: 'text', text_value: '7:20 AM' }, { gid: EN, type: 'text', text_value: '9:20 AM' }, { gid: TT, type: 'text', text_value: '120 Mins' }];
    const quiet = { ...base, custom_fields: cf, completed_at: '2026-12-06T07:30:00Z' } as AsanaTaskData;
    expect(buildTimeRecords({ ...quiet, due_on: '2026-12-03' }, { ...opts, stories: [] })[0]).toMatchObject({ workDate: '2026-12-03', dateSource: 'due_date', durationMinutes: 120, countable: true });
    expect(buildTimeRecords(quiet, { ...opts, stories: [] })[0]).toMatchObject({ workDate: '2026-12-06', dateSource: 'completed_day' });
  });
  it('a task closed the day after (its End would lie ahead of when it was typed) is counted on the day it was done', () => {
    // real case: Start 11:39 AM filled in when the task was created on Thursday 3 Dec, worked until 7:10 that evening, and
    // forgotten open; on Friday at 5:49 PM the Total (180) and the End "7:10 AM" were typed. It is Thursday's work:
    // 11:39 AM → 7:10 PM on the 3rd — not today, and not a night shift into Friday morning.
    const base = { gid: '1221131769128894', name: 'Yammak | Photobucket Account Issue', assignee: { gid: 'assem' }, memberships: [{ project: { gid: D } }, { project: { gid: M } }], completed: true, completed_at: '2026-12-04T15:50:00Z',
      custom_fields: [{ gid: ST, type: 'text', text_value: '11:39 AM' }, { gid: EN, type: 'text', text_value: '7:10 AM' }, { gid: TT, type: 'text', text_value: '180' }] } as AsanaTaskData;
    const typed = [st('a', TT, 'assem', '2026-12-04T15:49:50Z', '180'), st('b', EN, 'assem', '2026-12-04T15:49:56Z', '7:10 AM')];
    const opts = { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] };
    const r = buildTimeRecords({ ...base, created_at: '2026-12-03T09:39:00Z' }, { ...opts, stories: typed })[0];
    expect(r).toMatchObject({ workDate: '2026-12-03', dateSource: 'task_start_day', durationMinutes: 180, countable: true });
    expect([new Date(r?.startAt as number).toISOString(), new Date(r?.endAt as number).toISOString()]).toEqual(['2026-12-03T09:39:00.000Z', '2026-12-03T17:10:00.000Z']);
    expect(r?.details).toMatchObject({ autoFix: 'End time read as PM', closedLate: true });
    // nothing says it started on an earlier day (not known when the task was created): it is not moved
    expect(buildTimeRecords(base, { ...opts, stories: typed })[0]).toMatchObject({ workDate: '2026-12-04', dateSource: 'field_change_story' });
    // real case: "10:47 AM" / "10:20 AM" and a Total of 25 filled in at 10:21 while starting the task — swapped fields, the
    // same day, even though 10:47 was still ahead
    const ahead = [st('a', ST, 'assem', '2026-12-01T08:21:40Z', '10:47 AM'), st('b', EN, 'assem', '2026-12-01T08:21:50Z', '10:20 AM'), st('c', TT, 'assem', '2026-12-01T08:21:57Z', '25')];
    expect(buildTimeRecords({ ...task, custom_fields: [], created_at: '2026-11-30T08:00:00Z' }, { ...opts, stories: ahead })[0]).toMatchObject({ workDate: '2026-12-01', dateSource: 'field_change_story', durationMinutes: 25 });
    // created, with its Start, two days before it was closed: that day
    expect(buildTimeRecords({ ...base, created_at: '2026-12-02T09:39:00Z' }, { ...opts, stories: typed })[0]).toMatchObject({ workDate: '2026-12-02' });
    // typed after its own End the same day, an AM/PM slip stays on its day: "9:00 PM → 11:30 AM" for 150 min, typed at 1 PM
    const sameDay = [st('a', ST, 'assem', '2026-12-01T07:00:00Z', '9:00 PM'), st('b', EN, 'assem', '2026-12-01T11:00:00Z', '11:30 AM'), st('c', TT, 'assem', '2026-12-01T11:00:10Z', '150')];
    expect(buildTimeRecords({ ...task, custom_fields: [] }, { ...opts, stories: sameDay })[0]).toMatchObject({ workDate: '2026-12-01', intervalMinutes: 150, details: { autoFix: 'Start time read as AM' } });
  });
  it('work that really ran past midnight is counted on the day it started, with its real span', () => {
    const opts = { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] };
    // Start typed at 11:00 PM on Wednesday 2 Dec; End "1:10 AM" and Total typed at 1:15 AM on Thursday
    const night = [st('a', ST, 'assem', '2026-12-02T21:00:00Z', '11:00 PM'), st('b', EN, 'assem', '2026-12-02T23:15:00Z', '1:10 AM'), st('c', TT, 'assem', '2026-12-02T23:15:10Z', '2h')];
    const r = buildTimeRecords({ ...task, custom_fields: [] }, { ...opts, stories: night })[0];
    expect(r).toMatchObject({ workDate: '2026-12-02', durationMinutes: 120, intervalMinutes: 130, countable: true });
    expect([new Date(r?.startAt as number).toISOString(), new Date(r?.endAt as number).toISOString()]).toEqual(['2026-12-02T21:00:00.000Z', '2026-12-02T23:10:00.000Z']);
    // the same night, but the Start was filled in when the task was created (no story) and everything else typed in the morning
    const base = { gid: '1221000000000009', name: 'Night job', assignee: { gid: 'assem' }, memberships: [{ project: { gid: D } }, { project: { gid: M } }], created_at: '2026-12-02T20:55:00Z',
      custom_fields: [{ gid: ST, type: 'text', text_value: '11:00 PM' }, { gid: EN, type: 'text', text_value: '1:10 AM' }, { gid: TT, type: 'text', text_value: '2h' }] } as AsanaTaskData;
    const morning = [st('b', EN, 'assem', '2026-12-03T07:00:00Z', '1:10 AM'), st('c', TT, 'assem', '2026-12-03T07:00:10Z', '2h')];
    const m = buildTimeRecords(base, { ...opts, stories: morning })[0];
    expect(m).toMatchObject({ workDate: '2026-12-02', dateSource: 'start_day_overnight', durationMinutes: 120, details: { overnight: true } });
    expect([new Date(m?.startAt as number).toISOString(), new Date(m?.endAt as number).toISOString()]).toEqual(['2026-12-02T21:00:00.000Z', '2026-12-02T23:10:00.000Z']);
  });
  it('one entry per task per day: a value cleared and typed again the next day, landing back on the day of the work, replaces the first', () => {
    // real case: 50 mins logged on 1 Dec at 7:10 PM; next day at 12:11 PM the fields were emptied and three minutes later
    // typed again (3:00 PM → 7:09 PM, 50 mins). Typed before its own Start, the second entry is placed on 1 Dec too.
    const again = [
      st('a', EN, 'assem', '2026-12-01T17:10:13Z', '7:09 PM'), st('b', TT, 'assem', '2026-12-01T17:10:35Z', '50 mins'), st('c', TY, 'assem', '2026-12-01T17:10:56Z', '50 mins'),
      st('d', ST, 'assem', '2026-12-02T10:11:25Z', '9:00 AM'), st('e', EN, 'assem', '2026-12-02T10:11:25Z', null), st('f', TT, 'assem', '2026-12-02T10:11:25Z', null), st('g', TY, 'assem', '2026-12-02T10:11:25Z', null),
      st('h', ST, 'assem', '2026-12-02T10:14:19Z', '3:00 PM'), st('i', EN, 'assem', '2026-12-02T10:14:20Z', '7:09 PM'), st('j', TT, 'assem', '2026-12-02T10:14:20Z', '50 mins'), st('k', TY, 'assem', '2026-12-02T10:14:20Z', '50 mins'),
    ];
    const r = buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: again, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] });
    expect(r.filter((x) => x.countable).map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-12-01', 50]]); // once, not twice
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rawStart: '3:00 PM', rawEnd: '7:09 PM', isCurrent: true });
  });
  it('a Total typed just after midnight for the evening before belongs to the day its Start time was entered', () => {
    // Tuesday 1 Dec (Cairo): Start typed at 8:35 PM when the work began; End and Total typed at 12:06 AM on Wednesday
    const night = [st('a', ST, 'assem', '2026-12-01T18:35:00Z', '8:35 PM'), st('b', EN, 'assem', '2026-12-01T22:05:50Z', '11:57 PM'), st('c', TT, 'assem', '2026-12-01T22:06:14Z', '202 mins')];
    const r = buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: night, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] })[0];
    expect(r).toMatchObject({ workDate: '2026-12-01', dateSource: 'start_story_day', durationMinutes: 202, intervalMinutes: 202, personGid: 'assem', countable: true });
    expect(new Date(r?.startAt as number).toISOString()).toBe('2026-12-01T18:35:00.000Z');
    expect(new Date(r?.endAt as number).toISOString()).toBe('2026-12-01T21:57:00.000Z');
    expect(r?.details.dateFromStart).toBe(true);
    // a Start time left over from days ago says nothing about this entry: it stays on the day the Total was typed
    const stale = [st('a', ST, 'assem', '2026-11-26T18:35:00Z', '8:35 PM'), st('c', TT, 'assem', '2026-12-01T22:06:14Z', '202 mins')];
    expect(buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: stale, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] })[0]).toMatchObject({ workDate: '2026-12-02', dateSource: 'field_change_story', durationMinutes: 202 });
    // corrected again after midnight: still one entry on the day of the work, with the last value
    const again = [...night, st('d', TT, 'assem', '2026-12-01T22:20:00Z', '190 mins')];
    expect(buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: again, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] }).map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-12-01', 190]]);
    // typed after midnight, but the Start is earlier in that same night (12:10 AM → 12:40 AM, typed 12:45 AM): nothing to move
    const late = [st('a', ST, 'assem', '2026-12-01T18:35:00Z', '12:10 AM'), st('b', EN, 'assem', '2026-12-01T22:44:00Z', '12:40 AM'), st('c', TT, 'assem', '2026-12-01T22:45:00Z', '30 mins')];
    expect(buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: late, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] })[0]).toMatchObject({ workDate: '2026-12-02', dateSource: 'field_change_story' });
  });
  it('work logged the next morning (typed before its own start time) is placed on the previous working day', () => {
    // Sunday 29 Nov, typed 10:39 Cairo for "3:45 pm - 7:20 pm" -> Thursday 26 Nov (Fri/Sat are not workdays)
    const late = [st('a', ST, 'samaa', '2026-11-29T08:38:00Z', '3:45 pm'), st('b', EN, 'samaa', '2026-11-29T08:38:30Z', '7:20 pm'), st('c', TY, 'samaa', '2026-11-29T08:39:00Z', '215 m')];
    const r = buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: late, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] });
    expect(r[0]).toMatchObject({ workDate: '2026-11-26', dateSource: 'previous_workday_inferred', durationMinutes: 215, intervalMinutes: 215, personGid: 'assem', countable: true });
    expect(new Date(r[0]?.startAt as number).toISOString()).toBe('2026-11-26T13:45:00.000Z');
    expect(r[0]?.details.dateInferred).toBe(true);
    // "11:40 PM" → "12:15 PM", Total 35, typed at 12:46 PM: the PM on the Start is a slip for AM. Read that way the
    // work ended before it was typed, so it belongs to that same day — not to the day before.
    const slip = [st('a', ST, 'samaa', '2026-12-01T10:46:00Z', '11:40 PM'), st('b', EN, 'samaa', '2026-12-01T10:46:30Z', '12:15 PM'), st('c', TT, 'samaa', '2026-12-01T10:46:57Z', '35 Mins')];
    const fixed = buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: slip, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] })[0];
    expect(fixed).toMatchObject({ workDate: '2026-12-01', dateSource: 'field_change_story', durationMinutes: 35, intervalMinutes: 35, countable: true });
    expect(new Date(fixed?.startAt as number).toISOString()).toBe('2026-12-01T09:40:00.000Z');
    expect(fixed?.details).toMatchObject({ autoFix: 'Start time read as AM' });
    expect(fixed?.details.dateInferred).toBeUndefined();
    // typed after the work (18:03 for 3:55 pm - 6:02 pm) stays on its own day
    const same = [st('a', ST, 'assem', '2026-11-29T13:55:00Z', '3:55 PM'), st('b', EN, 'assem', '2026-11-29T16:03:00Z', '6:02 PM'), st('c', TT, 'assem', '2026-11-29T16:03:40Z', '2h ')];
    expect(buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: same, native: [], timezone: 'Africa/Cairo' })[0]).toMatchObject({ workDate: '2026-11-29', dateSource: 'field_change_story' });
  });
  it('auto-corrects a wrong or missing AM/PM on Start/End instead of rejecting the interval', () => {
    const run = (start: string, end: string, tot: string) => buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo',
      stories: [st('a', ST, 'assem', '2026-11-29T15:00:00Z', start), st('b', EN, 'assem', '2026-11-29T15:00:10Z', end), st('c', TT, 'assem', '2026-11-29T15:00:20Z', tot)] })[0];
    expect(run('3:25 pm', '4:50 am', '85min')).toMatchObject({ intervalMinutes: 85, discrepancyMinutes: 0, countable: true }); // real case from Asana
    expect(run('3:25 pm', '4:50 am', '85min')?.details.autoFix).toBe('End time read as PM');
    expect(run('5:00 pm', '6:15', '75')).toMatchObject({ intervalMinutes: 75 }); // no AM/PM on the end
    expect(run('9:00 am', '10:30 pm', '90')).toMatchObject({ intervalMinutes: 90 }); // 13.5 h span that disagrees with a 90 min total
    expect(run('9:00 am', '10:30 pm', '90')?.details.autoFix).toBe('End time read as AM');
    expect(run('9:00 am', '5:00 pm', '8h')).toMatchObject({ intervalMinutes: 480 }); // a real 8 h day is left alone
    expect(run('9:00 am', '5:00 pm', '8h')?.details.autoFix).toBeUndefined();
  });
  it('Total time empty with Start and End filled: nothing is counted — the person did not state a time (real case: 9:15→5:55 was being counted as 8 h 40)', () => {
    const r = buildTimeRecords({ ...task, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], native: [], timezone: 'Africa/Cairo',
      stories: [st('a', ST, 'assem', '2026-11-29T08:00:00Z', '10:00 am'), st('b', EN, 'assem', '2026-11-29T09:40:00Z', '11:35 am')] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rawTotal: null, durationMinutes: null, intervalMinutes: 95, workDate: '2026-11-29', personGid: 'assem', countable: false, reasonCode: 'blank_total' });
    expect(r[0]?.details).toMatchObject({ suggestedMinutes: 95 }); // shown as a hint for whoever fixes it, never counted
    expect(r[0]?.details.derivedFromInterval).toBeUndefined();
  });
  it('time belongs to the task owner only: with no assignee it is not counted for whoever typed it (a reviewer often does)', () => {
    const r = buildTimeRecords({ ...task, assignee: null }, { projects, effectiveProjectGids: [D, M], stories: [st('a', TT, 'samaa', '2026-11-29T08:00:00Z', '1h')], native: [], timezone: 'Africa/Cairo' });
    expect(r[0]).toMatchObject({ personGid: null, attributionSource: null, countable: false, reasonCode: 'no_attribution', durationMinutes: 60, workDate: '2026-11-29' });
    expect(r[0]?.details).toMatchObject({ enteredByGid: 'samaa' });
    // a comment log on an unassigned task creates nothing either
    const c = buildTimeRecords({ ...task, assignee: null, custom_fields: [] }, { projects, effectiveProjectGids: [D, M], stories: [], native: [], timezone: 'Africa/Cairo',
      comments: [{ gid: 'k', createdByGid: 'samaa', createdByName: 'samaa', createdAt: Date.parse('2026-11-29T10:00:00Z'), text: '10:00 - 11:00' }] });
    expect(c.filter((x) => x.countable)).toEqual([]);
  });
});

describe('Start/End typed without AM/PM', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const task: AsanaTaskData = { gid: 'ap1', name: 'No AM/PM', assignee: { gid: 'assem' }, completed: false, memberships: [{ project: { gid: D } }], custom_fields: [] };
  const st = (gid: string, field: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: 'assem', createdByName: 'assem', createdAt: Date.parse(at), newValue: v });
  const run = (start: string, end: string, total: string) => buildTimeRecords(task, { projects, effectiveProjectGids: [D], native: [], timezone: 'Africa/Cairo',
    stories: [st('a', ST, '2026-11-29T15:30:00Z', start), st('b', EN, '2026-11-29T15:30:10Z', end), st('c', TT, '2026-11-29T15:30:20Z', total)] })[0];
  const hhmm = (ms: number | null | undefined) => new Date((ms as number) + 2 * 3600000).toISOString().slice(11, 16);
  it('hours 1 to 7 are read as afternoon, so the work lands inside the working day', () => {
    const r = run('4:15', '4:38', '23 M');
    expect(r).toMatchObject({ intervalMinutes: 23, durationMinutes: 23 });
    expect([hhmm(r?.startAt), hhmm(r?.endAt)]).toEqual(['16:15', '16:38']);
    expect([hhmm(run('11:50', '1:05', '1h')?.startAt), hhmm(run('11:50', '1:05', '1h')?.endAt)]).toEqual(['11:50', '13:05']);
    expect([hhmm(run('9:14', '10:10', '56 min')?.startAt), hhmm(run('9:14', '10:10', '56 min')?.endAt)]).toEqual(['09:14', '10:10']);
    expect(hhmm(run('9 :10', '11:55', '31 M')?.startAt)).toBe('09:10'); // stray space, was unreadable
  });
  it('an explicit AM or a 24-hour time is never changed', () => {
    expect(hhmm(run('7:30 am', '9:00 am', '90')?.startAt)).toBe('07:30');
    expect(hhmm(run('14:00', '15:00', '1h')?.startAt)).toBe('14:00');
    // an early start typed without AM is recovered by the existing AM/PM correction
    expect([hhmm(run('7:30', '9:00', '90')?.startAt), hhmm(run('7:30', '9:00', '90')?.endAt)]).toEqual(['07:30', '09:00']);
  });
});

describe('the Estimated time travels with every entry', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ES = FIELD_GIDS.estimatedTime; const DD = FIELD_GIDS.estimatedDropdown;
  const projects = projectsMap();
  const run = (cf: AsanaTaskData['custom_fields']) => buildTimeRecords({ gid: 'es1', name: 'Est', assignee: { gid: 'assem' }, completed: false, memberships: [{ project: { gid: D } }], custom_fields: cf },
    { projects, effectiveProjectGids: [D], native: [], timezone: 'Africa/Cairo', stories: [{ gid: 's', fieldGid: TT, createdByGid: 'assem', createdByName: 'assem', createdAt: Date.parse('2026-11-29T10:00:00Z'), newValue: '88 min' }] })[0];
  it('from the text field, exactly as typed', () => {
    expect(run([{ gid: ES, type: 'text', text_value: '1h ' }])?.details).toMatchObject({ estimateRaw: '1h ', estimateMinutes: 60, estimateSource: 'text' });
    expect(run([{ gid: ES, type: 'text', text_value: '30 to 60 minutes' }])?.details).toMatchObject({ estimateMinutes: 60 });
  });
  it('from the dropdown when the text field is empty; nothing when both are', () => {
    expect(run([{ gid: ES, type: 'text', text_value: null }, { gid: DD, type: 'multi_enum', display_value: '1 hour' }])?.details).toMatchObject({ estimateRaw: '1 hour', estimateMinutes: 60, estimateSource: 'dropdown' });
    expect(run([{ gid: ES, type: 'text', text_value: '45 m' }, { gid: DD, type: 'multi_enum', display_value: '1 hour' }])?.details).toMatchObject({ estimateMinutes: 45, estimateSource: 'text' });
    const none = run([{ gid: ES, type: 'text', text_value: ' ' }]);
    expect(none?.details.estimateMinutes).toBeNull();
    expect(none?.details.estimateSource).toBeUndefined();
    expect(none).toMatchObject({ durationMinutes: 88, countable: true }); // the time itself is still counted
  });
});

describe('more recurring slips in Start/End (real values)', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const task: AsanaTaskData = { gid: 'sl1', name: 'Slips', assignee: { gid: 'assem' }, completed: false, memberships: [{ project: { gid: D } }], custom_fields: [] };
  const st = (gid: string, field: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: 'assem', createdByName: 'assem', createdAt: Date.parse(at), newValue: v });
  const run = (start: string, end: string, total: string) => buildTimeRecords(task, { projects, effectiveProjectGids: [D], native: [], timezone: 'Africa/Cairo',
    stories: [st('a', ST, '2026-11-29T15:30:00Z', start), st('b', EN, '2026-11-29T15:30:10Z', end), st('c', TT, '2026-11-29T15:30:20Z', total)] })[0];
  const iso = (ms: number | null | undefined) => new Date(ms as number).toISOString().slice(11, 16);
  it('a duration typed in End time is read as Start + duration', () => {
    const r = run('12:54', '30m', '30m');
    expect(r).toMatchObject({ durationMinutes: 30, intervalMinutes: 30, rawEnd: '30m', countable: true });
    expect([iso(r?.startAt), iso(r?.endAt)]).toEqual(['10:54', '11:24']);
    expect(r?.details.autoFix).toContain('duration');
    expect(run('3:01', '30 mins', '30 mins')).toMatchObject({ intervalMinutes: 30, countable: true });
    expect(run('3:01', '30 mins', '2h')).toMatchObject({ intervalMinutes: null, durationMinutes: 120 }); // disagrees with the Total: left alone
  });
  it('End and Total swapped, written with a dot', () => {
    expect(run('4.00', '5m', '4.05')).toMatchObject({ durationMinutes: 5, intervalMinutes: 5 }); // was read as 4 minutes
  });
  it('times given in KSA time are placed on the Cairo clock', () => {
    const r = run('10:00 am ksa time', '11:15 ksa time', '1hr 15mins'); // KSA is one hour ahead of Cairo in winter
    expect(r).toMatchObject({ durationMinutes: 75, intervalMinutes: 75 });
    expect([iso(r?.startAt), iso(r?.endAt)]).toEqual(['07:00', '08:15']);
    expect(run('1:15 ksa time', '2:00', '45 mins')).toMatchObject({ intervalMinutes: 45 }); // the zone is given once
  });
  it('Start and End typed in each other’s place are put back when their gap is the Total (real case)', () => {
    const r = run('2:39 PM', '2:33 PM', '6 Mins'); // was read as a 714 minute span starting at 2:39 am
    expect(r).toMatchObject({ durationMinutes: 6, intervalMinutes: 6, discrepancyMinutes: 0 });
    expect([iso(r?.startAt), iso(r?.endAt)]).toEqual(['12:33', '12:39']);
    expect(r?.details.autoFix).toContain('swapped');
  });
  it('several spans typed into the Start field are added up like a comment log', () => {
    const r = run('2:30-2:45\n3:45-4:30', '4:30', '1 hour');
    expect(r).toMatchObject({ durationMinutes: 60, countable: true });
    expect(r?.details).toMatchObject({ commentMinutes: 60, commentDiff: 0 });
    expect((r?.details.intervals as number[][]).length).toBe(2);
  });
});

describe('a Total with no change record in Asana (real cases)', () => {
  // Asana keeps no "changed Total time" story when the person who created or duplicated the task fills it in,
  // so on real data about a fifth of the week's time had no recorded day at all.
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const mk = (total: string, start: string | null, end: string | null, completedAt: string | null, assignee: string | null = 'karim'): AsanaTaskData => ({ gid: 'nd1', name: 'Raha | Competitor Analysis', assignee: assignee ? { gid: assignee } : null,
    completed: !!completedAt, completed_at: completedAt, memberships: [{ project: { gid: D } }],
    custom_fields: [{ gid: TT, type: 'text', text_value: total }, { gid: ST, type: 'text', text_value: start }, { gid: EN, type: 'text', text_value: end }] });
  const run = (t: AsanaTaskData) => buildTimeRecords(t, { projects, effectiveProjectGids: [D], stories: [], native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] })[0];
  it('is counted on the day the task was completed when Start→End ends before the completion time', () => {
    // 4:12 PM–4:20 PM, completed 16:30 Cairo on Monday 30 Nov
    const r = run(mk('8 mins', '4:12 PM', '4:20 PM', '2026-11-30T14:30:00.000Z'));
    expect(r).toMatchObject({ workDate: '2026-11-30', dateSource: 'completed_day', durationMinutes: 8, intervalMinutes: 8, personGid: 'karim', countable: true, reasonCode: 'ok', recordKey: 'custom:nd1' });
    expect(r?.details.dateFromCompletion).toBe(true);
    expect(run(mk('23 M', '4:15', '4:38', '2026-11-25T15:13:00.000Z'))).toMatchObject({ workDate: '2026-11-25', countable: true, durationMinutes: 23 }); // no AM/PM
    expect(run(mk('3:20', '2:45', '35 Mins', '2026-11-24T13:33:00.000Z'))).toMatchObject({ workDate: '2026-11-24', countable: true, durationMinutes: 35 }); // swapped fields too
  });
  it('Start→End later than the completion means the work was done before that day: the previous working day, labelled', () => {
    // 3:45 pm–4:36 pm, completed Sunday 29 Nov 09:59 -> Thursday 26 Nov
    const r = run(mk('50 MIN', '3:45 pm', '4:36 pm', '2026-11-29T07:59:00.000Z'));
    expect(r).toMatchObject({ workDate: '2026-11-26', dateSource: 'previous_workday_inferred', durationMinutes: 50, countable: true });
    expect(new Date(r?.startAt as number).toISOString()).toBe('2026-11-26T13:45:00.000Z');
    expect(r?.details).toMatchObject({ dateFromCompletion: true, dateInferred: true });
  });
  it('with a Total but no readable Start and End it is counted on the completion day as duration only', () => {
    const r = run(mk('45 m', null, null, '2026-11-30T14:30:00.000Z'));
    expect(r).toMatchObject({ workDate: '2026-11-30', dateSource: 'completed_day', durationMinutes: 45, countable: true, startAt: null });
    expect(run(mk('30 mins', 'Across the whole day', null, '2026-11-30T14:30:00.000Z'))).toMatchObject({ countable: true, durationMinutes: 30 });
  });
  it('waits while the task is open, and never counts a task with no assignee', () => {
    expect(run(mk('8 mins', '4:12 PM', '4:20 PM', null))).toMatchObject({ countable: false, reasonCode: 'no_date', workDate: null });
    expect(run(mk('8 mins', '4:12 PM', '4:20 PM', '2026-11-30T14:30:00.000Z', null))).toMatchObject({ countable: false, reasonCode: 'no_attribution' });
  });
  it('a recorded change always wins over the completion day', () => {
    const t = mk('8 mins', '4:12 PM', '4:20 PM', '2026-11-30T14:30:00.000Z');
    const r = buildTimeRecords(t, { projects, effectiveProjectGids: [D], native: [], timezone: 'Africa/Cairo', stories: [{ gid: 's', fieldGid: TT, createdByGid: 'samaa', createdByName: 'samaa', createdAt: Date.parse('2026-11-29T14:25:00Z'), newValue: '8 mins' }] })[0];
    expect(r).toMatchObject({ workDate: '2026-11-29', dateSource: 'field_change_story', countable: true });
  });
});

describe('End time and Total time typed in each other’s fields (real cases)', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const task: AsanaTaskData = { gid: 'sw1', name: 'Swapped', assignee: { gid: 'assem' }, completed: false, memberships: [{ project: { gid: D } }], custom_fields: [] };
  const st = (gid: string, field: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: 'assem', createdByName: 'assem', createdAt: Date.parse(at), newValue: v });
  const run = (start: string, end: string, total: string) => buildTimeRecords(task, { projects, effectiveProjectGids: [D], native: [], timezone: 'Africa/Cairo',
    stories: [st('a', ST, '2026-11-29T15:00:00Z', start), st('b', EN, '2026-11-29T15:00:10Z', end), st('c', TT, '2026-11-29T15:00:20Z', total)] })[0];
  it('are read the right way round; the raw values stay exactly as typed', () => {
    expect(run('9:15', '35 Mins', '9:50')).toMatchObject({ durationMinutes: 35, intervalMinutes: 35, discrepancyMinutes: 0, rawTotal: '9:50', rawEnd: '35 Mins', countable: true }); // was counted as 590 min
    expect(run('9:15', '35 Mins', '9:50')?.details.autoFix).toContain('each other');
    expect(run('12:15', '30', '12:45')).toMatchObject({ durationMinutes: 30, intervalMinutes: 30 }); // was 765 min
    expect(run('4:30', '1.5h', '6:00')).toMatchObject({ durationMinutes: 90, intervalMinutes: 90 }); // was 360 min
    expect(run('3:10', '175', ' 6:40')).toMatchObject({ durationMinutes: 175, intervalMinutes: 210, rawTotal: ' 6:40' }); // was 400 min
    expect(run('12:15', '20', '12:35')).toMatchObject({ durationMinutes: 20, intervalMinutes: 20 }); // "20" could be read as 8 pm: only the swap is consistent
  });
  it('when the swap is only a possibility the values are counted as typed and flagged', () => {
    const r = run('10:30', '35', '3:25'); // 35 min inside a 295 min span: not convincing
    expect(r).toMatchObject({ durationMinutes: 205, rawTotal: '3:25' });
    expect(r?.details).toMatchObject({ suspectSwap: true });
    expect(r?.details.swappedEndTotal).toBeUndefined();
  });
  it('a real h:mm Total is left alone', () => {
    expect(run('9:00 am', '11:00 am', '2:00')).toMatchObject({ durationMinutes: 120, intervalMinutes: 120 });
    expect(run('9:00 am', '11', '2:00')).toMatchObject({ durationMinutes: 120, intervalMinutes: 120 });
    expect(run('9:00 am', '11:00 am', '2:00')?.details.autoFix).toBeUndefined();
    expect(run('10:00 am', '10:45 am', '0:45')).toMatchObject({ durationMinutes: 45 });
  });
});

describe('time ranges written in comments', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const task: AsanaTaskData = { gid: 'c1', name: 'Report', assignee: { gid: 'assem' }, completed: false, memberships: [{ project: { gid: D } }], custom_fields: [] };
  const st = (gid: string, field: string, by: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: by, createdByName: by, createdAt: Date.parse(at), newValue: v });
  const cm = (gid: string, by: string, at: string, text: string) => ({ gid, createdByGid: by, createdByName: by, createdAt: Date.parse(at), text });
  const run = (stories: ReturnType<typeof st>[], comments: ReturnType<typeof cm>[], t: AsanaTaskData = task) =>
    buildTimeRecords(t, { projects, effectiveProjectGids: [D], stories, comments, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4] });
  const iso = (ms: number) => new Date(ms).toISOString();

  it('the owner’s from–to ranges are summed and confirm the Total time; each range is a verified interval', () => {
    // Sunday 29 Nov, Cairo = UTC+2
    const r = run([st('1', TT, 'assem', '2026-11-29T09:05:00Z', '47m')], [cm('k1', 'assem', '2026-11-29T09:04:00Z', 'اشتغلت من الساعة 10:03 لـ 10:20 ومن 10:30 لـ 11:00')])[0];
    expect(r).toMatchObject({ durationMinutes: 47, rawTotal: '47m', workDate: '2026-11-29', countable: true, personGid: 'assem' });
    expect(r?.details).toMatchObject({ commentMinutes: 47, commentDiff: 0, commentRanges: [[603, 620], [630, 660]], commentGids: ['k1'] });
    expect((r?.details.intervals as number[][]).map((x) => x.map(iso))).toEqual([['2026-11-29T08:03:00.000Z', '2026-11-29T08:20:00.000Z'], ['2026-11-29T08:30:00.000Z', '2026-11-29T09:00:00.000Z']]);
    expect(iso(r?.startAt as number)).toBe('2026-11-29T08:03:00.000Z');
    expect(iso(r?.endAt as number)).toBe('2026-11-29T09:00:00.000Z');
  });
  it('the given Total stays the counted value when the comment disagrees; the difference is recorded', () => {
    const r = run([st('1', TT, 'assem', '2026-11-29T09:05:00Z', '1h 30m')], [cm('k1', 'assem', '2026-11-29T09:04:00Z', '10:03 - 10:20 and 10:30 - 11:00')])[0];
    expect(r).toMatchObject({ durationMinutes: 90, countable: true });
    expect(r?.details).toMatchObject({ commentMinutes: 47, commentDiff: -43 });
  });
  it('several comments on the same day add up; other people’s comments and comments without times are ignored', () => {
    const r = run([st('1', TT, 'assem', '2026-11-29T13:00:00Z', '50')], [
      cm('k1', 'assem', '2026-11-29T08:25:00Z', 'from 10:00 to 10:20'), cm('k2', 'assem', '2026-11-29T12:00:00Z', '1:00 pm - 1:30 pm'),
      cm('k3', 'samaa', '2026-11-29T12:10:00Z', 'meeting 2:00 pm - 3:00 pm'), cm('k4', 'assem', '2026-11-29T12:20:00Z', 'done 5-10 items')])[0];
    expect(r?.details).toMatchObject({ commentMinutes: 50, commentDiff: 0, commentGids: ['k1', 'k2'] });
  });
  it('Start→End fields that span the breaks no longer look wrong when the comment explains the Total', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T08:03:00Z', '10:03 am'), st('b', EN, 'assem', '2026-11-29T09:00:00Z', '11:00 am'), st('1', TT, 'assem', '2026-11-29T09:05:00Z', '47m')],
      [cm('k1', 'assem', '2026-11-29T09:04:00Z', 'من 10:03 ل 10:20 ومن 10:30 ل 11:00')])[0];
    expect(r).toMatchObject({ durationMinutes: 47, intervalMinutes: 57, discrepancyMinutes: 10 });
    expect(r?.details.commentDiff).toBe(0);
    expect((r?.details.intervals as number[][]).length).toBe(2);
  });
  it('Start→End is kept as the interval when it matches the Total better than the comment does', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T08:00:00Z', '10:00 am'), st('b', EN, 'assem', '2026-11-29T09:00:00Z', '11:00 am'), st('1', TT, 'assem', '2026-11-29T09:05:00Z', '1h')],
      [cm('k1', 'assem', '2026-11-29T09:04:00Z', '10:00 - 10:20')])[0];
    expect(r).toMatchObject({ durationMinutes: 60, intervalMinutes: 60 });
    expect(r?.details.intervals).toBeUndefined();
    expect(r?.details).toMatchObject({ commentMinutes: 20, commentDiff: -40 });
    expect(iso(r?.endAt as number)).toBe('2026-11-29T09:00:00.000Z');
  });
  it('Total time forgotten but the owner logged ranges in a comment: their sum is counted, labelled', () => {
    const r = run([], [cm('k1', 'assem', '2026-11-29T10:00:00Z', 'من 10:03 ل 10:20 ومن 10:30 ل 11:00')]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rawTotal: null, durationMinutes: 47, workDate: '2026-11-29', personGid: 'assem', countable: true, reasonCode: 'ok', recordKey: 'custom:c1:2026-11-29' });
    expect(r[0]?.details.derivedFromComment).toBe(true);
    // a comment by someone who is not the assignee never creates time
    expect(run([], [cm('k1', 'samaa', '2026-11-29T10:00:00Z', 'meeting 10:00 - 11:00')]).filter((x) => x.countable)).toEqual([]);
  });
  it('ranges commented on the work day date the entry when the Total is typed a later day', () => {
    // commented Sunday 29 Nov, Total typed Monday morning
    const r = run([st('1', TT, 'assem', '2026-11-30T07:30:00Z', '47m')], [cm('k1', 'assem', '2026-11-29T09:04:00Z', '10:03 - 10:20, 10:30 - 11:00')])[0];
    expect(r).toMatchObject({ workDate: '2026-11-29', dateSource: 'comment_time_ranges', durationMinutes: 47, countable: true, recordKey: 'custom:c1:2026-11-30' });
    expect(r?.details).toMatchObject({ commentDiff: 0, dateFromComment: true });
  });
  it('ranges later than the moment they were written belong to the previous working day', () => {
    // Sunday 09:00 Cairo, "3:45 pm - 5:00 pm" -> Thursday 26 Nov
    const r = run([st('1', TT, 'assem', '2026-11-29T07:01:00Z', '75')], [cm('k1', 'assem', '2026-11-29T07:00:00Z', '3:45 pm - 5:00 pm')])[0];
    expect(r).toMatchObject({ workDate: '2026-11-26', dateSource: 'previous_workday_inferred', durationMinutes: 75 });
    expect(iso(r?.startAt as number)).toBe('2026-11-26T13:45:00.000Z');
  });
  it('"stopped at" / "back at" notes are taken out of Start→End and explain the Total (real case)', () => {
    // Start 9:45 am, End 12:00 pm (135 min), Total "2 h"; stopped 10:00, back 10:16 then corrected to 10:15
    const r = run([st('a', ST, 'assem', '2026-11-29T07:45:00Z', '9:45 am'), st('b', EN, 'assem', '2026-11-29T10:00:30Z', '12:00 pm'), st('1', TT, 'assem', '2026-11-29T10:01:00Z', '2 h')],
      [cm('k1', 'assem', '2026-11-29T08:02:00Z', 'stop at 10:00 for noorcom meeting'), cm('k2', 'assem', '2026-11-29T08:25:00Z', 'back at 10:16'), cm('k3', 'assem', '2026-11-29T08:26:00Z', 'back at 10:15')])[0];
    expect(r).toMatchObject({ durationMinutes: 120, intervalMinutes: 135, discrepancyMinutes: 15, countable: true });
    expect(r?.details).toMatchObject({ commentMode: 'pauses', commentMinutes: 120, commentDiff: 0, commentPauses: [[600, 615]], commentRanges: [[585, 600], [615, 720]] });
    expect((r?.details.intervals as number[][]).map((x) => x.map(iso))).toEqual([['2026-11-29T07:45:00.000Z', '2026-11-29T08:00:00.000Z'], ['2026-11-29T08:15:00.000Z', '2026-11-29T10:00:00.000Z']]);
  });
  it('a pause written as a range is taken out of Start→End too', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T10:00:00Z', '12:00 pm'), st('b', EN, 'assem', '2026-11-29T12:00:30Z', '2:00 pm'), st('1', TT, 'assem', '2026-11-29T12:01:00Z', '75')],
      [cm('k1', 'assem', '2026-11-29T11:15:00Z', 'pending from 12:15 PM to 1:00 PM for Meeting')])[0];
    expect(r?.details).toMatchObject({ commentMode: 'pauses', commentMinutes: 75, commentDiff: 0 });
  });
  it('a Total that ignores a noted pause is still what is counted, and the difference is recorded', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T07:20:00Z', '9:20 am'), st('b', EN, 'assem', '2026-11-29T08:00:30Z', '10:00 am'), st('1', TT, 'assem', '2026-11-29T08:01:00Z', '40 m')],
      [cm('k1', 'assem', '2026-11-29T07:33:00Z', 'stop at 9:30 for raha meeting'), cm('k2', 'assem', '2026-11-29T07:50:00Z', 'back at 9:45')])[0];
    expect(r).toMatchObject({ durationMinutes: 40, countable: true });
    expect(r?.details).toMatchObject({ commentMode: 'pauses', commentMinutes: 25, commentDiff: -15 });
  });
  it('a pause or a stop/back note never creates time by itself (real case: "pending from 12:15 PM to 1:00 PM for Meeting")', () => {
    expect(run([], [cm('k1', 'assem', '2026-11-29T11:15:00Z', 'pending from 12:15 PM to 1:00 PM for Meeting')]).filter((x) => x.countable)).toEqual([]);
    expect(run([], [cm('k1', 'assem', '2026-11-29T08:02:00Z', 'stopped at 10:00'), cm('k2', 'assem', '2026-11-29T08:20:00Z', 'back at 10:16')]).filter((x) => x.countable)).toEqual([]);
    // with a Total and no Start/End there is nothing to take the pause out of: the entry is left as it is
    const r = run([st('1', TT, 'assem', '2026-11-29T12:01:00Z', '75')], [cm('k1', 'assem', '2026-11-29T11:15:00Z', 'pending from 12:15 PM to 1:00 PM for Meeting')])[0];
    expect(r).toMatchObject({ durationMinutes: 75, startAt: null });
    expect(r?.details.commentMinutes).toBeUndefined();
  });
  it('Total empty, Start and End filled, pause noted: still not counted; the hint is the span less the pause', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T08:00:00Z', '10:00 am'), st('b', EN, 'assem', '2026-11-29T09:40:00Z', '11:35 am')],
      [cm('k1', 'assem', '2026-11-29T08:32:00Z', 'stopped at 10:30'), cm('k2', 'assem', '2026-11-29T08:46:00Z', 'back 10:45')]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rawTotal: null, durationMinutes: null, intervalMinutes: 95, countable: false, reasonCode: 'blank_total' });
    expect(r[0]?.details).toMatchObject({ suggestedMinutes: 80 });
  });
  it('meetings and waiting are read whichever way agrees with the Total (two real cases)', () => {
    // waiting left out by the person: 20 + (170 waiting) + 30 + 30, Total "80 M"
    const a = run([st('1', TT, 'assem', '2026-11-29T12:58:00Z', '80 M')], [
      cm('k1', 'assem', '2026-11-29T08:40:00Z', 'I prepared the sheet from 10:05 to 10:25.'), cm('k2', 'assem', '2026-11-29T12:33:00Z', 'From 10:25 to 1:15, I waited for the content to be updated and approved.'),
      cm('k3', 'assem', '2026-11-29T12:57:00Z', 'From 1:15 to 1:45, I updated the template again.'), cm('k4', 'assem', '2026-11-29T12:59:00Z', 'From 1:45 to 2:15, I uploaded the campaign.')])[0];
    expect(a?.details).toMatchObject({ commentMinutes: 80, commentDiff: 0, commentRanges: [[605, 625], [795, 855]] });
    // meetings counted by the person as part of the task: 10 + 39, Total "49"
    const b = run([st('1', TT, 'assem', '2026-11-29T08:59:00Z', '49')], [cm('k1', 'assem', '2026-11-29T08:58:00Z', 'Meeting with omar:9:00-9:10\nCalibration sheet : 9:10 -9:49')])[0];
    expect(b?.details).toMatchObject({ commentMinutes: 49, commentDiff: 0 });
    // with no Total to compare against, only what is plainly work is counted
    const c = run([], [cm('k1', 'assem', '2026-11-29T08:58:00Z', 'Meeting with omar:9:00-9:10\nCalibration sheet : 9:10 -9:49')])[0];
    expect(c).toMatchObject({ durationMinutes: 39, countable: true });
  });
  it('Total forgotten: the listed work spans are used in preference to the whole Start→End (real case)', () => {
    const r = run([st('a', ST, 'assem', '2026-11-29T14:57:00Z', '4:57'), st('b', EN, 'assem', '2026-11-29T16:01:00Z', '6:00')], [cm('k1', 'assem', '2026-11-29T16:02:00Z', '4:57 to 5:15\n5:48 to 6:00')]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rawTotal: null, durationMinutes: 30, intervalMinutes: 63, countable: true });
    expect(r[0]?.details).toMatchObject({ derivedFromComment: true, commentMinutes: 30 });
    expect(r[0]?.details.commentDiff).toBeUndefined();
  });
  it('without comments nothing changes', () => {
    const r = run([st('1', TT, 'assem', '2026-11-29T09:05:00Z', '47m')], [])[0];
    expect(r?.details.commentMinutes).toBeUndefined();
    expect(r).toMatchObject({ durationMinutes: 47, startAt: null });
  });
});

describe('field verification per project', () => {
  it('verifies configured GIDs against project custom field settings', () => {
    const projects = projectsMap();
    for (const gid of ['1210182543396088', '1203264719876738']) {
      const settings = doc.projects.find((p) => p.gid === gid)?.custom_field_settings ?? [];
      const v = verifyProjectFields(projects.get(gid)?.fieldMap ?? {}, settings);
      expect(v.every((x) => x.ok)).toBe(true);
    }
    const wrong = verifyProjectFields({ total_time: FIELD_GIDS.dataTotalTime }, doc.projects.find((p) => p.gid === '1210182543396088')?.custom_field_settings ?? []);
    expect(wrong[0]).toMatchObject({ key: 'total_time', ok: false, note: 'field is not attached to this project' });
  });
});

describe('the date on the task decides (owner’s rule, no exceptions)', () => {
  const D = '1203264719876738';
  const TT = FIELD_GIDS.dataTotalTime; const ST = FIELD_GIDS.startTime; const EN = FIELD_GIDS.endTime;
  const projects = projectsMap();
  const st = (gid: string, field: string, by: string, at: string, v: string | null) => ({ gid, fieldGid: field, createdByGid: by, createdByName: by, createdAt: Date.parse(at), newValue: v });
  const cm = (gid: string, by: string, at: string, text: string) => ({ gid, createdByGid: by, createdByName: by, createdAt: Date.parse(at), text });
  const task = (extra: Partial<AsanaTaskData>): AsanaTaskData => ({ gid: 't1', name: 'Task', assignee: { gid: 'zeinab' }, completed: true, completed_at: '2026-12-08T16:10:00Z', memberships: [{ project: { gid: D } }],
    custom_fields: [{ gid: ST, type: 'text', text_value: '4:00 PM' }, { gid: EN, type: 'text', text_value: '4:40 PM' }, { gid: TT, type: 'text', text_value: '40' }], ...extra } as AsanaTaskData);
  const run = (t: AsanaTaskData, stories: ReturnType<typeof st>[], comments: ReturnType<typeof cm>[] = []) =>
    buildTimeRecords(t, { projects, effectiveProjectGids: [D], stories, comments, native: [], timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4, 5, 6] });
  const typedToday = [st('a', ST, 'zeinab', '2026-12-08T15:59:00Z', '4:00 PM'), st('b', EN, 'zeinab', '2026-12-08T16:00:00Z', '4:40 PM'), st('c', TT, 'zeinab', '2026-12-08T16:01:00Z', '40')];
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

  it('a task due yesterday, closed this morning, is yesterday’s — with its times on yesterday', () => {
    const r = run(task({ due_on: '2026-12-07' }), typedToday);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ workDate: '2026-12-07', dateSource: 'due_date', durationMinutes: 40, countable: true, details: { dateFromDue: true, evidenceDay: '2026-12-08' } });
    expect([iso(r[0]?.startAt ?? null), iso(r[0]?.endAt ?? null)]).toEqual(['2026-12-07T14:00:00.000Z', '2026-12-07T14:40:00.000Z']);
  });
  it('a task due today whose time was typed yesterday is today’s; one due on a coming day is that day’s, not today’s', () => {
    const yesterday = typedToday.map((x) => ({ ...x, createdAt: x.createdAt - 86400000 }));
    expect(run(task({ due_on: '2026-12-08' }), yesterday)[0]).toMatchObject({ workDate: '2026-12-08', dateSource: 'due_date' });
    expect(run(task({ due_on: '2026-12-30' }), typedToday)[0]).toMatchObject({ workDate: '2026-12-30', dateSource: 'due_date' });
    // on its own due date nothing moves and nothing is labelled
    expect(run(task({ due_on: '2026-12-08' }), typedToday)[0]).toMatchObject({ workDate: '2026-12-08', dateSource: 'field_change_story' });
    // no due date: the day the evidence gives
    expect(run(task({}), typedToday)[0]).toMatchObject({ workDate: '2026-12-08', dateSource: 'field_change_story' });
  });
  it('a value Asana has no record of, task ticked on another day: its due date', () => {
    expect(run(task({ due_on: '2026-12-03' }), [])[0]).toMatchObject({ workDate: '2026-12-03', dateSource: 'due_date', countable: true });
    expect(run(task({ due_on: '2026-12-10' }), [])[0]).toMatchObject({ workDate: '2026-12-10', dateSource: 'due_date', countable: true });
    // still open: it waits for completion (a copy prepared for a coming day carries values nobody worked yet)
    expect(run(task({ due_on: '2026-12-03', completed: false, completed_at: null }), [])[0]).toMatchObject({ workDate: null, reasonCode: 'no_date' });
  });
  it('an earlier use of a reused task keeps its own day; only the current entry goes to the due date', () => {
    const r = run(task({ due_on: '2026-12-08' }), [st('a', TT, 'zeinab', '2026-12-01T10:00:00Z', '30'), st('b', TT, 'zeinab', '2026-12-02T08:00:00Z', null), st('c', TT, 'zeinab', '2026-12-07T10:00:00Z', '40')]);
    expect(r.map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-12-01', 30], ['2026-12-08', 40]]);
  });

  describe('a task that runs over several days (start date before due date)', () => {
    const ranged = (extra: Partial<AsanaTaskData> = {}) => task({ start_on: '2026-12-02', due_on: '2026-12-08', completed: false, completed_at: null, ...extra });
    it('time typed on a day inside its dates stays on that day', () => {
      const r = run(ranged(), [st('a', TT, 'zeinab', '2026-12-03T10:00:00Z', '30'), st('b', TT, 'zeinab', '2026-12-05T10:00:00Z', '45')]);
      expect(r.map((x) => [x.workDate, x.durationMinutes, x.dateSource])).toEqual([['2026-12-03', 30, 'field_change_story'], ['2026-12-05', 45, 'field_change_story']]);
      // typed after the due date: the due date; before the start date: the start date
      expect(run(ranged(), [st('a', TT, 'zeinab', '2026-12-10T10:00:00Z', '30')])[0]).toMatchObject({ workDate: '2026-12-08', dateSource: 'due_date' });
      expect(run(ranged(), [st('a', TT, 'zeinab', '2026-11-30T10:00:00Z', '30')])[0]).toMatchObject({ workDate: '2026-12-02', dateSource: 'start_date' });
    });
    it('real case: work logged in a comment on Dec 2, the Total typed by the reviewer on Dec 8 — it is Dec 2’s work', () => {
      const r = run(ranged({ custom_fields: [{ gid: TT, type: 'text', text_value: '35 Mins' }] }), [st('a', TT, 'samaa', '2026-12-08T07:17:00Z', '35 Mins')],
        [cm('k', 'zeinab', '2026-12-02T13:06:00Z', 'journey 1 about 10:25 AM to 10:40 AM (15 mins). Journeys 2 and 3 about 11:04 AM to 11:24 AM (20 mins together). Total 35 mins.')]);
      expect(r.map((x) => [x.workDate, x.durationMinutes, x.countable])).toEqual([['2026-12-02', 35, true]]);
      expect(r[0]?.details).toMatchObject({ splitFromDay: '2026-12-08' });
    });
    it('several days logged in comments: each day gets its logged time out of the Total, the rest stays where the Total was typed', () => {
      const r = run(ranged({ custom_fields: [{ gid: TT, type: 'text', text_value: '3h' }] }), [st('a', TT, 'zeinab', '2026-12-06T15:00:00Z', '3h')],
        [cm('k1', 'zeinab', '2026-12-03T12:00:00Z', 'من 10 ل 11'), cm('k2', 'zeinab', '2026-12-06T12:00:00Z', 'امبارح من 1:00 ل 1:30 pm')]);
      expect(r.map((x) => [x.workDate, x.durationMinutes])).toEqual([['2026-12-03', 60], ['2026-12-05', 30], ['2026-12-06', 90]]);
      expect(r.reduce((n, x) => n + (x.durationMinutes ?? 0), 0)).toBe(180);
    });
    it('a day logged only in a comment, with no Total after it: counted on that day (or the day the comment names), waiting for a lead', () => {
      const r = run(ranged({ custom_fields: [] }), [], [cm('k1', 'zeinab', '2026-12-04T12:00:00Z', '9:00 - 10:00'), cm('k2', 'zeinab', '2026-12-06T08:00:00Z', '5/12\n2:00 - 2:45 pm')]);
      expect(r.map((x) => [x.workDate, x.durationMinutes, x.countable])).toEqual([['2026-12-04', 60, true], ['2026-12-05', 45, true]]);
      expect(r.every((x) => x.details.derivedFromComment === true)).toBe(true);
    });
  });
});
