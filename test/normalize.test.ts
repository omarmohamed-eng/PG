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
