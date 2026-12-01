import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, q } from '../src/db.js';
import { apiFor, syncProjects } from '../src/asana/sync.js';
import { AsanaError, type AsanaClient } from '../src/asana/client.js';
import { getSyncState, setSyncState } from '../src/services/settings.js';
import { resetDb } from './helpers/db.js';

let dir = '';
const edit = (fn: (doc: { stories: Record<string, unknown[]>; tasks: { gid: string; modified_at?: string; completed?: boolean; completed_at?: string | null; custom_fields: { gid: string; text_value?: string | null; display_value?: string | null }[] }[] }) => void) => {
  const file = path.join(dir, 'asana.json');
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  fn(doc);
  writeFileSync(file, JSON.stringify(doc));
};
const minutes = async (gid: string) => (await q<{ duration_minutes: number | null }>("select duration_minutes from time_records where source='demo' and task_gid=$1 and kind='asana_custom' and is_current", [gid]))[0]?.duration_minutes;

beforeAll(async () => { dir = await resetDb(); });
afterAll(async () => { await closePool(); });

describe('sync v2', () => {
  it('imports an old open task (upcoming work) and skips a task completed long ago', async () => {
    edit((doc) => {
      const open = doc.tasks.find((t) => t.gid === '1209200000000003'); // open, pretend untouched for years
      if (open) open.modified_at = '2020-01-01T00:00:00.000Z';
      const old = doc.tasks.find((t) => t.gid === '1209200000000009'); // completed long ago, not modified since
      if (old) { old.completed_at = '2020-02-01T00:00:00.000Z'; old.modified_at = '2020-02-01T00:00:00.000Z'; }
    });
    const r = await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'full');
    expect(r.skipped).toBeUndefined();
    const gids = (await q<{ gid: string }>("select gid from asana_tasks where source='demo'")).map((x) => x.gid);
    expect(gids).toContain('1209200000000003');
    expect(gids).not.toContain('1209200000000009');
  });

  it('records progress and coverage so dashboards can tell partial from complete', async () => {
    const p = await getSyncState<{ state: string; tasksSeen: number; tasksProcessed: number }>('progress:demo');
    expect(p).toMatchObject({ state: 'complete' });
    expect(p?.tasksProcessed).toBeGreaterThanOrEqual(p?.tasksSeen ?? 99);
    const c = await getSyncState<Record<string, string>>('coverage:demo');
    expect(Object.keys(c ?? {})).toEqual(expect.arrayContaining(['recentSince', 'recentAt', 'openAt', 'backfillAt', 'backfillDays', 'subtaskSearch']));
  });

  it('resuming or repeating a full sync re-fetches no task details (unchanged tasks are skipped)', async () => {
    const log: string[] = [];
    const r = await syncProjects((await apiFor('demo', { log })) as AsanaClient, 'demo', 'full');
    expect(r.detailFetches).toBe(0);
    expect(log.filter((l) => /\/(stories|time_tracking_entries)$/.test(l))).toEqual([]);
    expect(r.unchangedSkipped).toBeGreaterThan(5);
  });

  it('a subtask changed on its own (parent untouched, not in any project) is found through search', async () => {
    expect(await minutes('1209200000001111')).toBe(60);
    edit((doc) => {
      const sub = doc.tasks.find((t) => t.gid === '1209200000001111');
      const f = sub?.custom_fields.find((x) => x.gid === '1220663920902334');
      if (sub && f) { f.text_value = '75 min'; f.display_value = '75 min'; sub.modified_at = new Date(Date.now() + 60000).toISOString(); }
      doc.stories['1209200000001111']?.push({ gid: 's-y1a1-2', resource_type: 'story', resource_subtype: 'text_custom_field_changed', created_at: '2026-11-29T08:30:00.000Z',
        created_by: { gid: '1209100000000004', name: 'Zeinab' }, custom_field: { gid: '1220663920902334', name: 'Total time' }, new_text_value: '75 min' });
    });
    const log: string[] = [];
    await syncProjects((await apiFor('demo', { log })) as AsanaClient, 'demo', 'incremental');
    expect(log.some((l) => l.includes('/tasks/search'))).toBe(true);
    expect(await minutes('1209200000001111')).toBe(75);
  });

  it('comments are stored exactly as written; the assignee’s from–to ranges are summed against the Total time', async () => {
    const gid = '1220774158083277'; // Total "1h 30m", Start 1:27 PM, End 3:35 PM (a 128 minute span)
    const text = 'اشتغلت من 1:27 م لـ 2:10 م ومن 2:48 م لـ 3:35 م ';
    edit((doc) => {
      doc.stories[gid]?.push({ gid: 's-a2-c1', resource_type: 'story', resource_subtype: 'comment_added', created_at: '2026-11-29T12:41:00.000Z', created_by: { gid: '1209100000000001', name: 'Raha' }, text });
      const t = doc.tasks.find((x) => x.gid === gid);
      if (t) t.modified_at = new Date(Date.now() + 120000).toISOString();
    });
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect((await q<{ text: string }>("select text from task_comments where source='demo' and gid='s-a2-c1'"))[0]?.text).toBe(text);
    const rec = (await q<{ duration_minutes: number; raw_total: string; interval_minutes: number; details: Record<string, unknown> }>(
      "select duration_minutes, raw_total, interval_minutes, details from time_records where source='demo' and task_gid=$1 and kind='asana_custom' and is_current", [gid]))[0];
    expect(rec).toMatchObject({ duration_minutes: 90, raw_total: '1h 30m', interval_minutes: 128 });
    expect(rec?.details).toMatchObject({ commentMinutes: 90, commentDiff: 0, commentRanges: [[807, 850], [888, 935]] });
    expect((rec?.details.intervals as unknown[]).length).toBe(2);
  });

  it('a comment added later (Asana does not change modified_at for comments) is picked up by the periodic comment refresh', async () => {
    const gid = '1220774158083277';
    edit((doc) => { doc.stories[gid]?.push({ gid: 's-a2-c2', resource_type: 'story', resource_subtype: 'comment_added', created_at: '2026-11-29T13:50:00.000Z', created_by: { gid: '1209100000000001', name: 'Raha' }, text: '3:35 pm - 3:45 pm' }); });
    const diff = async () => (await q<{ details: Record<string, unknown> }>("select details from time_records where source='demo' and task_gid=$1 and kind='asana_custom' and is_current", [gid]))[0]?.details.commentDiff;
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect(await diff()).toBe(0); // refreshed a moment ago: not yet
    await setSyncState('comments_refresh:demo', { at: new Date(Date.now() - 16 * 60000).toISOString() });
    const log: string[] = [];
    await syncProjects((await apiFor('demo', { log })) as AsanaClient, 'demo', 'incremental');
    expect(log).toContain(`GET /tasks/${gid}/stories`);
    expect(log.filter((l) => l.endsWith('/time_tracking_entries'))).toEqual([]);
    expect(await diff()).toBe(10);
    // a deleted comment disappears on the next refresh
    edit((doc) => { doc.stories[gid] = (doc.stories[gid] ?? []).filter((x) => (x as { gid: string }).gid !== 's-a2-c2'); });
    await setSyncState('comments_refresh:demo', { at: new Date(Date.now() - 16 * 60000).toISOString() });
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect(await diff()).toBe(0);
  });

  it('a task deleted in Asana while its comments are being re-read does not stop the sync; it is marked deleted', async () => {
    const gone = '1220718539442545';
    const api = (await apiFor('demo')) as AsanaClient;
    const real = api.stories.bind(api);
    (api as unknown as { stories: (g: string) => unknown }).stories = (g: string) => { if (g === gone) throw new AsanaError(`not found: /tasks/${g}/stories`, 404); return real(g); };
    await setSyncState('comments_refresh:demo', { at: new Date(Date.now() - 16 * 60000).toISOString() });
    // comments are re-read for tasks active since yesterday: make this one recent whatever day the test runs on
    await q("update asana_tasks set modified_at = now() where source='demo' and gid=$1", [gone]);
    const r = await syncProjects(api, 'demo', 'incremental');
    expect(r.notes.join(' ')).toContain(`${gone} no longer exists`);
    expect((await getSyncState<{ state: string }>('progress:demo'))?.state).toBe('complete');
    expect((await q<{ deleted: boolean }>("select deleted from asana_tasks where source='demo' and gid=$1", [gone]))[0]?.deleted).toBe(true);
    expect(await q("select 1 from time_records where source='demo' and task_gid=$1", [gone])).toEqual([]);
    // still in Asana after all (the fixture has it): the next full listing brings it back
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'full');
    expect((await q<{ deleted: boolean }>("select deleted from asana_tasks where source='demo' and gid=$1", [gone]))[0]?.deleted).toBe(false);
    expect(await minutes(gone)).toBe(120);
  });

  it('reads what sits in each team board\'s "For Review" section, from the section itself, on every sync', async () => {
    const queue = async () => (await q<{ project_gid: string; task_gid: string; assignee_name: string | null; section_name: string }>("select project_gid, task_gid, assignee_name, section_name from review_queue where source='demo' order by project_gid, position"));
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect(await queue()).toEqual([
      { project_gid: '1203264719876738', task_gid: '1220774158083277', assignee_name: 'Raha', section_name: 'For Review' },
      { project_gid: '1203264719876738', task_gid: '1209200000000004', assignee_name: 'Mona', section_name: 'For Review' },
      { project_gid: '1209999000000002', task_gid: '1209200000000021', assignee_name: 'Ahmed', section_name: 'For review' }, // the name is matched whatever its capitals
    ]);
    // a task dragged out of the section, and one dragged in: neither changes modified_at here, and both are seen
    edit((doc) => {
      const section = (gid: string, s: { gid: string; name: string }) => { const m = (doc.tasks.find((t) => t.gid === gid) as unknown as { memberships: { project: { gid: string }; section?: unknown }[] }).memberships.find((x) => x.project.gid === '1203264719876738'); if (m) m.section = s; };
      section('1209200000000004', { gid: '1209300000000001', name: 'Tasks' });
      section('1209200000000003', { gid: '1209300000000002', name: 'For Review' });
    });
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect((await queue()).filter((x) => x.project_gid === '1203264719876738').map((x) => x.task_gid).sort()).toEqual(['1209200000000003', '1220774158083277']);
    expect((await getSyncState<{ at: string }>('review_queue:demo'))?.at).toBeTruthy();
  });

  it('never runs two syncs for the same source at once', async () => {
    const [a, b] = await Promise.all([
      syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'full'),
      syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'full'),
    ]);
    expect([a.skipped, b.skipped].filter(Boolean)).toHaveLength(1);
  });

  it('a failed run is recorded as an error state and the next run recovers', async () => {
    const bad = (await apiFor('demo')) as AsanaClient;
    (bad as unknown as { projectTasks: () => never }).projectTasks = () => { throw new Error('boom'); };
    await expect(syncProjects(bad, 'demo', 'full')).rejects.toThrow('boom');
    expect((await getSyncState<{ state: string; message: string }>('progress:demo'))).toMatchObject({ state: 'error', message: 'boom' });
    await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'incremental');
    expect((await getSyncState<{ state: string }>('progress:demo'))?.state).toBe('complete');
  });
});
