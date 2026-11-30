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
      attributionSource: 'field_change_story', dateSource: 'field_change_story',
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
  it('recorded worker can differ from the task owner', () => {
    expect(custom('1209200000000005')).toMatchObject({ durationMinutes: 195, personGid: '1209100000000002', ownerGid: '1209100000000003', countable: true, startAt: null });
  });
  it('no field-change story and fallback off -> not countable with a precise reason', () => {
    expect(custom('1209200000000007')).toMatchObject({ durationMinutes: 45, countable: false, reasonCode: 'no_attribution' });
  });
  it('assignee/completed_at fallbacks are opt-in per project and labelled', () => {
    const projects = projectsMap();
    const dt = projects.get('1203264719876738');
    if (dt) dt.options = { attributionFallback: 'assignee', dateFallback: 'completed_at' };
    expect(custom('1209200000000007', projects)).toMatchObject({ countable: true, attributionSource: 'assignee_fallback', dateSource: 'completed_at_fallback', workDate: '2026-11-26' });
  });
  it('nested subtasks inherit project scope from ancestors', () => {
    expect(custom('1209200000001111')).toMatchObject({ durationMinutes: 60, projectGid: '1210182543396088', fieldGid: FIELD_GIDS.yammakTotalTime, intervalMinutes: 60, countable: true });
  });
  it('both fields filled with different values -> uses priority project and flags the conflict', () => {
    const r = custom('1209200000000012');
    expect(r).toMatchObject({ rawTotal: '1h', durationMinutes: 60, projectGid: '1210182543396088' });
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

  it('keeps each person’s entry on its own day instead of only the current value', () => {
    expect(rows.map((r) => [r.workDate, r.personGid, r.rawTotal, r.durationMinutes, r.countable, r.isCurrent])).toEqual([
      ['2026-11-24', 'assem', '1h 15m', 75, true, false],
      ['2026-11-29', 'omar', '75', 75, true, false],
      ['2026-11-30', 'assem', '54  mins', 54, true, true],
    ]);
    expect(new Set(rows.map((r) => r.recordKey)).size).toBe(3);
  });
  it('uses the Start/End values as they stood on that day', () => {
    expect(rows[1]).toMatchObject({ rawStart: '5:00 pm', rawEnd: '6:15 pm', intervalMinutes: 75, discrepancyMinutes: 0 });
    expect(rows[2]).toMatchObject({ rawStart: '12:00 PM', rawEnd: '12:54 PM', intervalMinutes: 54 });
    expect(rows[0]).toMatchObject({ rawStart: null, intervalMinutes: null }); // only an End was set that day
  });
  it('several edits by one person on one day count once, with the last value', () => {
    const more = [...stories, st('13', TT, 'assem', '2026-11-30T11:30:00Z', '1h')];
    const r = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories: more, native: [], timezone: 'Africa/Cairo' }).filter((x) => x.workDate === '2026-11-30');
    expect(r).toHaveLength(1);
    expect(r[0]?.durationMinutes).toBe(60);
  });
  it('the same person filling both projects’ fields on one day is counted once', () => {
    const both = [st('a', TT, 'omar', '2026-11-29T08:00:00Z', '1h'), st('b', TY, 'omar', '2026-11-29T08:01:00Z', '2h')];
    const r = buildTimeRecords(task, { projects, effectiveProjectGids: [D, M], stories: both, native: [], timezone: 'Africa/Cairo' });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fieldGid: TT, durationMinutes: 60 });
    expect(r[0]?.details.fieldConflict).toBe(true);
  });
  it('a value cleared by the end of the day leaves no entry for that day', () => {
    const cleared = [st('a', TT, 'omar', '2026-11-29T08:00:00Z', '1h'), st('b', TT, 'omar', '2026-11-29T09:00:00Z', null)];
    const t2 = { ...task, custom_fields: [] };
    expect(buildTimeRecords(t2, { projects, effectiveProjectGids: [D, M], stories: cleared, native: [], timezone: 'Africa/Cairo' }).filter((x) => x.countable)).toEqual([]);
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
