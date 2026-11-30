import type pg from 'pg';
import { q, tx, notifyChange } from '../db.js';
import { config } from '../config.js';
import { AsanaClient, AsanaError, type AsanaTaskWithMeta } from './client.js';
import { createFixtureFetch } from './fixture-fetch.js';
import { buildTimeRecords, ownProjectGids, verifyProjectFields, DEFAULT_OPTIONS, DEFAULT_REQUIREMENTS, type AsanaTaskData, type FieldStory, type NativeEntry, type ProjectConfig } from './normalize.js';
import { getSettings, setSyncState, getSyncState, type DataSource } from '../services/settings.js';
import { getAccessToken } from './oauth.js';

export async function loadProjectConfigs(): Promise<Map<string, ProjectConfig>> {
  const rows = await q<{ gid: string; name: string; enabled: boolean; priority: number; team_slug: string | null; field_map: ProjectConfig['fieldMap']; requirements: Partial<ProjectConfig['requirements']>; options: Partial<ProjectConfig['options']> }>(
    'select gid, name, enabled, priority, team_slug, field_map, requirements, options from projects');
  return new Map(rows.map((r) => [r.gid, {
    gid: r.gid, name: r.name, enabled: r.enabled, priority: r.priority, teamSlug: r.team_slug, fieldMap: r.field_map,
    requirements: { ...DEFAULT_REQUIREMENTS, ...r.requirements }, options: { ...DEFAULT_OPTIONS, ...r.options },
  }]));
}

export async function apiFor(source: DataSource, extra: { log?: string[]; fail429Once?: boolean; pageSize?: number } = {}): Promise<AsanaClient | null> {
  const settings = await getSettings();
  if (source === 'demo') {
    if (!config.asanaFixturesDir) return null;
    return new AsanaClient({ fetch: createFixtureFetch(config.asanaFixturesDir, extra), baseUrl: 'https://fixture.invalid/api/1.0', getToken: async () => 'fixture', sleep: async () => undefined, allowWrites: false });
  }
  const token = await getAccessToken().catch(() => null);
  if (!token) return null;
  return new AsanaClient({ fetch: fetch as unknown as ConstructorParameters<typeof AsanaClient>[0]['fetch'], baseUrl: config.asanaBaseUrl, getToken: async () => (await getAccessToken()) ?? '', allowWrites: settings.asanaWritesEnabled });
}

async function effectiveProjectsFor(c: pg.PoolClient, source: DataSource, task: AsanaTaskData): Promise<string[]> {
  const own = ownProjectGids(task);
  if (own.length || !task.parent) return own;
  const r = await c.query<{ effective_projects: string[] }>('select effective_projects from asana_tasks where source = $1 and gid = $2', [source, task.parent.gid]);
  return r.rows[0]?.effective_projects ?? [];
}

export async function upsertTask(c: pg.PoolClient, source: DataSource, t: AsanaTaskData): Promise<string[]> {
  const eff = await effectiveProjectsFor(c, source, t);
  await c.query(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, due_on, parent_gid, permalink_url, modified_at, custom_fields, memberships, effective_projects, deleted, synced_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,false,now())
    on conflict (source, gid) do update set name=excluded.name, notes=excluded.notes, assignee_gid=excluded.assignee_gid, assignee_name=excluded.assignee_name,
      completed=excluded.completed, completed_at=excluded.completed_at, due_on=excluded.due_on, parent_gid=excluded.parent_gid, permalink_url=excluded.permalink_url,
      modified_at=excluded.modified_at, custom_fields=excluded.custom_fields, memberships=excluded.memberships, effective_projects=excluded.effective_projects, deleted=false, synced_at=now()`,
  [source, t.gid, t.name, t.notes ?? null, t.assignee?.gid ?? null, t.assignee?.name ?? null, !!t.completed, t.completed_at ?? null, t.due_on ?? null, t.parent?.gid ?? null,
    t.permalink_url ?? null, t.modified_at ?? null, JSON.stringify(t.custom_fields ?? []), JSON.stringify(t.memberships ?? []), eff]);
  if (t.assignee?.gid) {
    await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, t.assignee.gid, t.assignee.name ?? null]);
  }
  return eff;
}

/** Fetches a task's field-change stories and native time entries and stores them (deduplicated by GID). */
async function syncTaskChildren(api: AsanaClient, source: DataSource, gid: string, notes: string[]) {
  const stories: { gid: string; fieldGid: string | null; by: string | null; byName: string | null; at: string; value: string | null }[] = [];
  for await (const s of api.stories(gid)) {
    if (!s.resource_subtype?.includes('custom_field')) continue;
    stories.push({ gid: s.gid, fieldGid: s.custom_field?.gid ?? null, by: s.created_by?.gid ?? null, byName: s.created_by?.name ?? null, at: s.created_at, value: s.new_text_value ?? (s.new_value === undefined ? null : JSON.stringify(s.new_value)) });
  }
  const entries: { gid: string; minutes: number | null; on: string | null; by: string | null; attr: string | null; names: [string, string | undefined][] }[] = [];
  try {
    for await (const e of api.timeEntries(gid)) {
      entries.push({ gid: e.gid, minutes: e.duration_minutes ?? null, on: e.entered_on ?? null, by: e.created_by?.gid ?? null, attr: e.attributable_to?.gid ?? null,
        names: [[e.created_by?.gid ?? '', e.created_by?.name], [e.attributable_to?.gid ?? '', e.attributable_to?.name]] });
    }
  } catch (e) {
    if (e instanceof AsanaError && (e.status === 402 || e.status === 403 || e.status === 404)) notes.push(`time entries unavailable for ${gid} (${e.status})`);
    else throw e;
  }
  await tx(async (c) => {
    for (const s of stories) {
      await c.query(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (source, gid) do update set new_value = excluded.new_value, created_by_name = excluded.created_by_name`, [source, s.gid, gid, s.fieldGid, s.by, s.byName, s.at, s.value]);
      if (s.by) await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, s.by, s.byName]);
    }
    const keep = entries.map((e) => e.gid);
    await c.query('delete from native_time_entries where source = $1 and task_gid = $2 and not (gid = any($3))', [source, gid, keep]);
    for (const e of entries) {
      await c.query(`insert into native_time_entries (source, gid, task_gid, duration_minutes, entered_on, created_by_gid, attributable_to_gid) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict (source, gid) do update set duration_minutes = excluded.duration_minutes, entered_on = excluded.entered_on, attributable_to_gid = excluded.attributable_to_gid`,
      [source, e.gid, gid, e.minutes, e.on, e.by, e.attr]);
      for (const [g, n] of e.names) if (g) await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, g, n ?? null]);
    }
  });
}

async function syncTaskTree(api: AsanaClient, source: DataSource, task: AsanaTaskWithMeta, touched: Set<string>, notes: string[], depth = 0) {
  if (touched.has(task.gid)) return; // tasks shared across projects are fetched once per run
  touched.add(task.gid);
  await tx((c) => upsertTask(c, source, task));
  await syncTaskChildren(api, source, task.gid, notes);
  if (depth >= 6 || task.num_subtasks === 0) return;
  for await (const sub of api.subtasks(task.gid)) await syncTaskTree(api, source, sub, touched, notes, depth + 1);
}

export interface SyncResult { source: DataSource; mode: string; tasks: number; requests: number; rateLimited: number; notes: string[]; ms: number }

export async function syncProjects(api: AsanaClient, source: DataSource, mode: 'full' | 'incremental'): Promise<SyncResult> {
  const t0 = Date.now();
  const projects = [...(await loadProjectConfigs()).values()].filter((p) => p.enabled).sort((a, b) => a.priority - b.priority);
  const last = await getSyncState<{ at: string }>(`last_success:${source}`);
  // overlap window so edits made during the previous run are not missed
  const since = mode === 'incremental' && last?.at ? new Date(Date.parse(last.at) - 10 * 60000).toISOString() : undefined;
  const touched = new Set<string>();
  const notes: string[] = [];
  // Open tasks plus tasks completed within the window, so a full reconcile does not re-read years of history.
  const completedSince = config.syncCompletedSinceDays > 0 ? new Date(Date.now() - config.syncCompletedSinceDays * 86400000).toISOString() : undefined;
  for (const p of projects) for await (const t of api.projectTasks(p.gid, since, completedSince)) await syncTaskTree(api, source, t, touched, notes);
  await reprocess(source, mode === 'full' ? null : [...touched]);
  const result = { source, mode, tasks: touched.size, requests: api.requests, rateLimited: api.rateLimited, notes, ms: Date.now() - t0 };
  await setSyncState(`last_success:${source}`, { at: new Date(t0).toISOString(), ...result });
  await notifyChange('sync', { source });
  return result;
}

/** Webhook path: fetch only the affected tasks (and their subtree / parent chain). */
export async function syncTasksByGid(api: AsanaClient, source: DataSource, gids: string[]): Promise<number> {
  const touched = new Set<string>();
  const notes: string[] = [];
  for (const gid of gids) {
    const t = await api.task(gid);
    if (!t) { await q('update asana_tasks set deleted = true where source = $1 and gid = $2', [source, gid]); touched.add(gid); continue; }
    // ensure ancestors exist so subtasks inherit project scope
    const chain: AsanaTaskWithMeta[] = [];
    let parent = t.parent?.gid;
    for (let i = 0; parent && i < 6; i++) {
      const exists = await q('select 1 from asana_tasks where source = $1 and gid = $2', [source, parent]);
      if (exists.length) break;
      const pt = await api.task(parent);
      if (!pt) break;
      chain.unshift(pt);
      parent = pt.parent?.gid;
    }
    for (const pt of chain) { await tx((c) => upsertTask(c, source, pt)); touched.add(pt.gid); }
    await syncTaskTree(api, source, t, touched, notes);
  }
  await reprocess(source, [...touched]);
  await setSyncState(`last_success:${source}`, { at: new Date().toISOString(), source, mode: 'webhook', tasks: touched.size, requests: api.requests, notes });
  await notifyChange('sync', { source });
  return touched.size;
}

/**
 * Rebuilds time_records from stored raw Asana data. Idempotent: records are keyed by
 * (source, record_key), so re-running after a mapping change replaces rows instead of adding them.
 */
export async function reprocess(source: DataSource, gids: string[] | null): Promise<{ tasks: number; records: number }> {
  // subtasks inherit subtree inherits projects: refresh effective_projects for subtasks first
    await q(`with recursive tree as (
        select gid, effective_projects from asana_tasks where source = $1 and parent_gid is null
        union all select t.gid, case when jsonb_array_length(t.memberships) > 0 then t.effective_projects else tree.effective_projects end
        from asana_tasks t join tree on t.parent_gid = tree.gid where t.source = $1)
      update asana_tasks a set effective_projects = tree.effective_projects from tree where a.source = $1 and a.gid = tree.gid and a.effective_projects is distinct from tree.effective_projects`, [source]);
  const projects = await loadProjectConfigs();
  const { schedule } = await getSettings();
  const tasks = await q<{ gid: string; name: string; notes: string | null; assignee_gid: string | null; completed: boolean; completed_at: Date | null; due_on: string | null; parent_gid: string | null; custom_fields: AsanaTaskData['custom_fields']; memberships: AsanaTaskData['memberships']; effective_projects: string[] }>(
    `select gid, name, notes, assignee_gid, completed, completed_at, due_on, parent_gid, custom_fields, memberships, effective_projects from asana_tasks
     where source = $1 and not deleted ${gids ? 'and gid = any($2)' : ''}`, gids ? [source, gids] : [source]);
  const all = gids ?? tasks.map((t) => t.gid);
  const stories = await q<{ task_gid: string; gid: string; field_gid: string | null; created_by_gid: string | null; created_by_name: string | null; created_at: Date; new_value: string | null }>(
    'select task_gid, gid, field_gid, created_by_gid, created_by_name, created_at, new_value from field_stories where source = $1 and task_gid = any($2)', [source, all]);
  const entries = await q<{ task_gid: string; gid: string; duration_minutes: number | null; entered_on: string | null; created_by_gid: string | null; attributable_to_gid: string | null }>(
    'select task_gid, gid, duration_minutes, entered_on, created_by_gid, attributable_to_gid from native_time_entries where source = $1 and task_gid = any($2)', [source, all]);
  const sBy = new Map<string, FieldStory[]>();
  for (const s of stories) {
    const list = sBy.get(s.task_gid) ?? [];
    list.push({ gid: s.gid, fieldGid: s.field_gid, createdByGid: s.created_by_gid, createdByName: s.created_by_name, createdAt: s.created_at.getTime(), newValue: s.new_value });
    sBy.set(s.task_gid, list);
  }
  const eBy = new Map<string, NativeEntry[]>();
  for (const e of entries) {
    const list = eBy.get(e.task_gid) ?? [];
    list.push({ gid: e.gid, durationMinutes: e.duration_minutes, enteredOn: e.entered_on, createdByGid: e.created_by_gid, attributableToGid: e.attributable_to_gid });
    eBy.set(e.task_gid, list);
  }
  let count = 0;
  await tx(async (c) => {
    const keys: string[] = [];
    for (const t of tasks) {
      const task: AsanaTaskData = { gid: t.gid, name: t.name, notes: t.notes, assignee: t.assignee_gid ? { gid: t.assignee_gid } : null, completed: t.completed,
        completed_at: t.completed_at ? t.completed_at.toISOString() : null, due_on: t.due_on, parent: t.parent_gid ? { gid: t.parent_gid } : null, custom_fields: t.custom_fields, memberships: t.memberships };
      const rows = buildTimeRecords(task, { projects, effectiveProjectGids: t.effective_projects, stories: sBy.get(t.gid) ?? [], native: eBy.get(t.gid) ?? [], timezone: schedule.timezone });
      for (const r of rows) {
        keys.push(r.recordKey);
        count++;
        await c.query(`insert into time_records (source, record_key, kind, task_gid, person_gid, owner_gid, work_date, duration_minutes, raw_total, raw_start, raw_end, start_at, end_at,
            interval_minutes, discrepancy_minutes, parse_status, project_gid, field_gid, attribution_source, date_source, countable, reason_code, reason_detail, details, computed_at)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24, now())
          on conflict (source, record_key) do update set kind=excluded.kind, task_gid=excluded.task_gid, person_gid=excluded.person_gid, owner_gid=excluded.owner_gid, work_date=excluded.work_date,
            duration_minutes=excluded.duration_minutes, raw_total=excluded.raw_total, raw_start=excluded.raw_start, raw_end=excluded.raw_end, start_at=excluded.start_at, end_at=excluded.end_at,
            interval_minutes=excluded.interval_minutes, discrepancy_minutes=excluded.discrepancy_minutes, parse_status=excluded.parse_status, project_gid=excluded.project_gid, field_gid=excluded.field_gid,
            attribution_source=excluded.attribution_source, date_source=excluded.date_source, countable=excluded.countable, reason_code=excluded.reason_code, reason_detail=excluded.reason_detail,
            details=excluded.details, computed_at=now()`,
        [source, r.recordKey, r.kind, r.taskGid, r.personGid, r.ownerGid, r.workDate, r.durationMinutes, r.rawTotal, r.rawStart, r.rawEnd,
          r.startAt === null ? null : new Date(r.startAt), r.endAt === null ? null : new Date(r.endAt), r.intervalMinutes, r.discrepancyMinutes, r.parseStatus,
          r.projectGid, r.fieldGid, r.attributionSource, r.dateSource, r.countable, r.reasonCode, r.reasonDetail, JSON.stringify(r.details)]);
      }
    }
    // remove records that no longer apply (e.g. project disabled, entry deleted) for the processed tasks
    await c.query('delete from time_records where source = $1 and task_gid = any($2) and not (record_key = any($3))', [source, all, keys]);
  });
  return { tasks: tasks.length, records: count };
}

export async function verifyProjects(api: AsanaClient): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const p of (await loadProjectConfigs()).values()) {
    if (!p.enabled) continue;
    try {
      const settings = [];
      for await (const s of api.customFieldSettings(p.gid)) settings.push(s);
      const v = verifyProjectFields(p.fieldMap, settings);
      out[p.gid] = v;
      await q('update projects set verification = $2, verified_at = now() where gid = $1', [p.gid, JSON.stringify(v)]);
    } catch (e) {
      out[p.gid] = { error: (e as Error).message };
      await q('update projects set verification = $2, verified_at = now() where gid = $1', [p.gid, JSON.stringify({ error: (e as Error).message })]);
    }
  }
  return out;
}
