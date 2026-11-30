import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, q } from '../src/db.js';
import { apiFor, reprocess, syncProjects, syncTasksByGid, verifyProjects } from '../src/asana/sync.js';
import { AsanaClient } from '../src/asana/client.js';
import { resetDb } from './helpers/db.js';

let dir = '';
const rec = (gid: string) => q<{ duration_minutes: number | null; raw_total: string | null; countable: boolean; field_gid: string }>("select duration_minutes, raw_total, countable, field_gid from time_records where source='demo' and kind='asana_custom' and task_gid=$1", [gid]);
const totals = async () => (await q<{ n: number; m: number }>("select count(*)::int n, coalesce(sum(duration_minutes) filter (where countable),0)::int m from time_records where source='demo'"))[0];

beforeAll(async () => { dir = await resetDb(); });
afterAll(async () => { await closePool(); });

describe('fixture sync through the real Asana client', () => {
  it('paginates, retries a 429, follows nested subtasks and dedupes multi-homed tasks', async () => {
    const log: string[] = [];
    const api = (await apiFor('demo', { log, fail429Once: true, pageSize: 2 })) as AsanaClient;
    const r = await syncProjects(api, 'demo', 'full');
    expect(r.tasks).toBe(13);
    expect(api.rateLimited).toBe(1);
    expect(log.filter((l) => l.startsWith('GET /tasks') && !l.includes('/tasks/')).length).toBeGreaterThan(3); // several pages
    const [multi] = await q<{ n: number; eff: string[] }>("select count(*)::int n, max(effective_projects) eff from asana_tasks where source='demo' and gid='1220718539442545'");
    expect(multi?.n).toBe(1);
    expect(multi?.eff).toEqual(['1210182543396088', '1203264719876738']);
    const [nested] = await q<{ effective_projects: string[] }>("select effective_projects from asana_tasks where source='demo' and gid='1209200000001111'");
    expect(nested?.effective_projects).toEqual(['1210182543396088']);
    expect(await rec('1220718539442545')).toEqual([{ duration_minutes: 120, raw_total: '2h ', countable: true, field_gid: '1220654123082988' }]);
    expect(await rec('1220774158083277')).toEqual([{ duration_minutes: 90, raw_total: '1h 30m', countable: true, field_gid: '1220654123082988' }]);
    const native = await q("select * from time_records where source='demo' and kind='asana_native'");
    expect(native).toHaveLength(2);
  });

  it('re-syncing and reprocessing never double counts', async () => {
    const before = await totals();
    const api = (await apiFor('demo')) as AsanaClient;
    await syncProjects(api, 'demo', 'full');
    await reprocess('demo', null);
    await reprocess('demo', null);
    expect(await totals()).toEqual(before);
  });

  it('mapping changes reprocess affected records idempotently', async () => {
    const before = await totals();
    await q(`update projects set field_map = field_map || '{"total_time":"999"}' where gid='1210182543396088'`);
    await reprocess('demo', null);
    expect((await rec('1209200000000111'))[0]).toMatchObject({ duration_minutes: null, countable: false });
    expect((await rec('1220718539442545'))[0]).toMatchObject({ duration_minutes: 120 }); // Data Tasks field still applies
    await q(`update projects set field_map = field_map || '{"total_time":"1220663920902334"}' where gid='1210182543396088'`);
    await reprocess('demo', null);
    expect(await totals()).toEqual(before);
  });

  it('incremental sync picks up edits; webhook path fetches only the affected task', async () => {
    const file = path.join(dir, 'asana.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const t = doc.tasks.find((x: { gid: string }) => x.gid === '1220774158083277');
    t.custom_fields.find((f: { gid: string }) => f.gid === '1220654123082988').text_value = '2h 15m';
    t.modified_at = '2099-01-01T00:00:00.000Z';
    // Asana records every field change as a story; same person, same day -> the day's last value counts
    doc.stories['1220774158083277'].push({ gid: 's-a2-2', resource_type: 'story', resource_subtype: 'text_custom_field_changed', created_at: '2026-11-29T12:50:00.000Z',
      created_by: { gid: '1209100000000001', name: 'Raha' }, custom_field: { gid: '1220654123082988', name: 'total time' }, new_text_value: '2h 15m' });
    writeFileSync(file, JSON.stringify(doc));
    const log: string[] = [];
    const api = (await apiFor('demo', { log })) as AsanaClient;
    await syncTasksByGid(api, 'demo', ['1220774158083277']);
    expect((await rec('1220774158083277'))[0]?.duration_minutes).toBe(135);
    const touchedTasks = new Set(log.map((l) => /\/tasks\/(\d+)/.exec(l)?.[1]).filter(Boolean));
    expect([...touchedTasks]).toEqual(['1220774158083277']);
    const log2: string[] = [];
    const r = await syncProjects((await apiFor('demo', { log: log2 })) as AsanaClient, 'demo', 'incremental');
    expect(r.tasks).toBeLessThan(5);
  });

  it('a task deleted in Asana is marked deleted on webhook fetch', async () => {
    const api = (await apiFor('demo')) as AsanaClient;
    await q("insert into asana_tasks (source, gid, name) values ('demo','1209299999999999','gone')");
    await syncTasksByGid(api, 'demo', ['1209299999999999']);
    expect((await q<{ deleted: boolean }>("select deleted from asana_tasks where source='demo' and gid='1209299999999999'"))[0]?.deleted).toBe(true);
  });

  it('verifies custom field GIDs for Yammak and Data Tasks', async () => {
    const v = (await verifyProjects((await apiFor('demo')) as AsanaClient)) as Record<string, { ok: boolean }[]>;
    expect(v['1210182543396088']?.every((x) => x.ok)).toBe(true);
    expect(v['1203264719876738']?.every((x) => x.ok)).toBe(true);
  });

  it('completed_since keeps open tasks and drops tasks completed before the window', async () => {
    const api = (await apiFor('demo')) as AsanaClient;
    const gids: string[] = [];
    for await (const t of api.projectTasks('1203264719876738', undefined, '2026-11-27T00:00:00.000Z')) gids.push(t.gid);
    expect(gids).toContain('1209200000000003'); // open
    expect(gids).toContain('1220718539442545'); // completed 29 Nov
    expect(gids).not.toContain('1209200000000007'); // completed 26 Nov
    expect(gids).not.toContain('1209200000000009'); // completed 25 Nov
  });

  it('refuses Asana writes unless enabled', async () => {
    const api = new AsanaClient({ fetch: async () => { throw new Error('should not be called'); }, baseUrl: 'x', getToken: async () => 't' });
    await expect((api as unknown as { request: (m: string, p: string) => Promise<unknown> }).request('PUT', '/tasks/1')).rejects.toThrow(/writes are disabled/);
  });
});
