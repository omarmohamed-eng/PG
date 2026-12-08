import type pg from 'pg';
import { q, tx, notifyChange, getPool } from '../db.js';
import { config } from '../config.js';
import { AsanaClient, AsanaError, type AsanaTaskWithMeta } from './client.js';
import { createFixtureFetch } from './fixture-fetch.js';
import { buildTimeRecords, ownProjectGids, verifyProjectFields, DEFAULT_OPTIONS, DEFAULT_REQUIREMENTS, type AsanaTaskData, type FieldStory, type NativeEntry, type ProjectConfig, type TaskComment } from './normalize.js';
import { getSettings, setSyncState, getSyncState, type DataSource } from '../services/settings.js';
import { getAccessToken } from './oauth.js';
import { WORKSPACE_GID } from './defaults.js';
import { addDays, localDateOf, zonedToUtc } from '../lib/time.js';
import { applicable, latestDecisions } from '../services/approvals.js';

export async function loadProjectConfigs(): Promise<Map<string, ProjectConfig>> {
  const rows = await q<{ gid: string; name: string; enabled: boolean; priority: number; team_slug: string | null; kind: 'team' | 'brand'; field_map: ProjectConfig['fieldMap']; requirements: Partial<ProjectConfig['requirements']>; options: Partial<ProjectConfig['options']> }>(
    'select gid, name, enabled, priority, team_slug, kind, field_map, requirements, options from projects');
  return new Map(rows.map((r) => [r.gid, {
    gid: r.gid, name: r.name, enabled: r.enabled, priority: r.priority, teamSlug: r.team_slug, kind: r.kind, fieldMap: r.field_map,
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
  await c.query(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, due_on, parent_gid, permalink_url, modified_at, custom_fields, memberships, effective_projects, deleted, synced_at, created_at_asana, start_on)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,false,now(),$16,$17)
    on conflict (source, gid) do update set name=excluded.name, notes=excluded.notes, assignee_gid=excluded.assignee_gid, assignee_name=excluded.assignee_name,
      completed=excluded.completed, completed_at=excluded.completed_at, due_on=excluded.due_on, start_on=excluded.start_on, parent_gid=excluded.parent_gid, permalink_url=excluded.permalink_url,
      modified_at=excluded.modified_at, custom_fields=excluded.custom_fields, memberships=excluded.memberships, effective_projects=excluded.effective_projects, deleted=false, synced_at=now(),
      created_at_asana=coalesce(excluded.created_at_asana, asana_tasks.created_at_asana)`,
  [source, t.gid, t.name, t.notes ?? null, t.assignee?.gid ?? null, t.assignee?.name ?? null, !!t.completed, t.completed_at ?? null, t.due_on ?? null, t.parent?.gid ?? null,
    t.permalink_url ?? null, t.modified_at ?? null, JSON.stringify(t.custom_fields ?? []), JSON.stringify(t.memberships ?? []), eff, t.created_at ?? null, t.start_on ?? null]);
  if (t.assignee?.gid) {
    await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, t.assignee.gid, t.assignee.name ?? null]);
  }
  return eff;
}

// ---------------------------------------------------------------------------------------------
// Sync v2: priority phases, batches that become visible as they land, cheap resume.
// ---------------------------------------------------------------------------------------------
export type SyncPhase = 'recent' | 'open' | 'backfill' | 'webhook';
export type SyncStateName = 'fetching' | 'processing' | 'complete' | 'error';
export interface SyncProgress {
  state: SyncStateName; mode: string; phase: SyncPhase | null; startedAt: string; updatedAt: string;
  tasksSeen: number; tasksProcessed: number; unchangedSkipped: number; detailFetches: number; requests: number; message?: string;
}
/** What the stored data covers, so dashboards can say when numbers are still partial. */
export interface SyncCoverage { recentSince?: string; recentAt?: string; openAt?: string; backfillAt?: string; backfillDays?: number; subtaskSearch?: 'ok' | 'unavailable' }

const BATCH = 50;
const CONCURRENCY = 4;

// Asana requests run concurrently, database writes one at a time: concurrent upserts into the same
// lookup rows (asana_users) in different orders deadlock.
let writeQueue: Promise<unknown> = Promise.resolve();
function serialWrite<T>(fn: () => Promise<T>): Promise<T> {
  const p = writeQueue.then(fn);
  writeQueue = p.catch(() => undefined);
  return p;
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const item = items[i++] as T; await fn(item); } });
  await Promise.all(workers);
}

/** Details fetched per task changed (v2: Start/End history, v3: comments): bump to refresh stored tasks once. */
const DETAILS_VERSION = 3;

/** GIDs of every time field (Total, Start, End) configured on any enabled project. */
function totalFieldGids(projects: Map<string, ProjectConfig>): Set<string> {
  const s = new Set<string>();
  for (const p of projects.values()) if (p.enabled) for (const k of ['total_time', 'start_time', 'end_time'] as const) { const g = p.fieldMap[k]; if (g) s.add(g); }
  return s;
}

/** Field-change stories (who entered the time, and when) and native time entries for one task. */
async function fetchTaskDetails(api: AsanaClient, source: DataSource, t: Pick<AsanaTaskWithMeta, 'gid' | 'modified_at'>, want: { stories: boolean; entries: boolean }, notes: string[], mark = true) {
  const gid = t.gid;
  const stories: { gid: string; fieldGid: string | null; by: string | null; byName: string | null; at: string; value: string | null }[] = [];
  const comments: { gid: string; by: string | null; byName: string | null; at: string; text: string }[] = [];
  if (want.stories) {
    for await (const s of api.stories(gid)) {
      if (s.resource_subtype === 'comment_added') { comments.push({ gid: s.gid, by: s.created_by?.gid ?? null, byName: s.created_by?.name ?? null, at: s.created_at, text: s.text ?? '' }); continue; }
      if (!s.resource_subtype?.includes('custom_field')) continue;
      stories.push({ gid: s.gid, fieldGid: s.custom_field?.gid ?? null, by: s.created_by?.gid ?? null, byName: s.created_by?.name ?? null, at: s.created_at, value: s.new_text_value ?? (s.new_value === undefined ? null : JSON.stringify(s.new_value)) });
    }
  }
  const entries: { gid: string; minutes: number | null; on: string | null; by: string | null; attr: string | null; names: [string, string | undefined][] }[] = [];
  if (want.entries) {
    try {
      for await (const e of api.timeEntries(gid)) {
        entries.push({ gid: e.gid, minutes: e.duration_minutes ?? null, on: e.entered_on ?? null, by: e.created_by?.gid ?? null, attr: e.attributable_to?.gid ?? null,
          names: [[e.created_by?.gid ?? '', e.created_by?.name], [e.attributable_to?.gid ?? '', e.attributable_to?.name]] });
      }
    } catch (e) {
      if (e instanceof AsanaError && (e.status === 402 || e.status === 403 || e.status === 404)) { if (notes.length < 20) notes.push(`time entries unavailable for ${gid} (${e.status})`); } else throw e;
    }
  }
  await serialWrite(() => tx(async (c) => {
    for (const s of stories) {
      await c.query(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (source, gid) do update set new_value = excluded.new_value, created_by_name = excluded.created_by_name`, [source, s.gid, gid, s.fieldGid, s.by, s.byName, s.at, s.value]);
      if (s.by) await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, s.by, s.byName]);
    }
    if (want.stories) {
      // comments can be edited or deleted in Asana: mirror what is there now
      await c.query('delete from task_comments where source = $1 and task_gid = $2 and not (gid = any($3))', [source, gid, comments.map((x) => x.gid)]);
      for (const x of comments) {
        await c.query(`insert into task_comments (source, gid, task_gid, created_by_gid, created_by_name, created_at, text) values ($1,$2,$3,$4,$5,$6,$7)
          on conflict (source, gid) do update set text = excluded.text, created_by_name = excluded.created_by_name`, [source, x.gid, gid, x.by, x.byName, x.at, x.text]);
        if (x.by) await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, x.by, x.byName]);
      }
    }
    if (!mark) return; // comments-only refresh: native entries and the resume marker are left as they are
    // no native time on the task (or freshly fetched): drop entries that no longer exist
    await c.query('delete from native_time_entries where source = $1 and task_gid = $2 and not (gid = any($3))', [source, gid, entries.map((e) => e.gid)]);
    for (const e of entries) {
      await c.query(`insert into native_time_entries (source, gid, task_gid, duration_minutes, entered_on, created_by_gid, attributable_to_gid) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict (source, gid) do update set duration_minutes = excluded.duration_minutes, entered_on = excluded.entered_on, attributable_to_gid = excluded.attributable_to_gid`,
      [source, e.gid, gid, e.minutes, e.on, e.by, e.attr]);
      for (const [g, n] of e.names) if (g) await c.query('insert into asana_users (source, gid, name) values ($1,$2,$3) on conflict (source, gid) do update set name = coalesce(excluded.name, asana_users.name)', [source, g, n ?? null]);
    }
    await c.query('update asana_tasks set children_synced_for = $3, details_version = $4 where source = $1 and gid = $2', [source, gid, t.modified_at ?? null, DETAILS_VERSION]);
  }));
}

interface RunCtx {
  api: AsanaClient; source: DataSource; totals: Set<string>; seen: Set<string>; notes: string[]; progress: SyncProgress;
  /** Re-list subtasks of open parents even when the parent looks unchanged (periodic reconcile). */
  refreshSubtasks: boolean;
  /** Fetch details even when the task looks unchanged (webhook events: a new comment does not change modified_at). */
  force?: boolean;
  /** Tasks whose stories were read from Asana in this run. */
  fetched?: Set<string>;
}

async function saveProgress(run: RunCtx, patch: Partial<SyncProgress> = {}) {
  Object.assign(run.progress, patch, { updatedAt: new Date().toISOString(), requests: run.api.requests });
  await setSyncState(`progress:${run.source}`, run.progress);
}

/**
 * Stores a batch of tasks and brings their details up to date. A task whose modified_at (and native
 * time total) has not changed since its details were last fetched costs no Asana requests, which is
 * what makes an interrupted or repeated sync cheap to resume.
 */
async function processBatch(run: RunCtx, tasks: AsanaTaskWithMeta[], depth = 0): Promise<string[]> {
  if (!tasks.length) return [];
  const { api, source } = run;
  const prior = new Map((await q<{ gid: string; children_synced_for: Date | null; actual_time_minutes: number | null; details_version: number }>(
    'select gid, children_synced_for, actual_time_minutes, details_version from asana_tasks where source = $1 and gid = any($2)', [source, tasks.map((t) => t.gid)])).map((r) => [r.gid, r]));
  await tx(async (c) => {
    for (const t of tasks) {
      await upsertTask(c, source, t);
      await c.query('update asana_tasks set actual_time_minutes = $3, num_subtasks = $4 where source = $1 and gid = $2', [source, t.gid, t.actual_time_minutes ?? null, t.num_subtasks ?? null]);
    }
  });
  const touched = tasks.map((t) => t.gid);
  const changed = tasks.filter((t) => {
    const p = prior.get(t.gid);
    const same = !!p?.children_synced_for && p.details_version === DETAILS_VERSION && !!t.modified_at && p.children_synced_for.getTime() === Date.parse(t.modified_at) && (p.actual_time_minutes ?? null) === (t.actual_time_minutes ?? null);
    if (same && !run.force) run.progress.unchangedSkipped++;
    return !same || !!run.force;
  });
  await mapLimit(changed, CONCURRENCY, async (t) => {
    // stories carry the time fields' history and the comments (a work log can live in comments alone);
    // native entries only matter when Asana reports tracked time
    const want = { stories: true, entries: t.actual_time_minutes === undefined || (t.actual_time_minutes ?? 0) > 0 };
    run.progress.detailFetches++;
    await fetchDetailsOrGone(run, t, want);
    run.fetched?.add(t.gid);
  });
  if (depth < 6) {
    const parents = tasks.filter((t) => t.num_subtasks !== 0 && (changed.includes(t) || (run.refreshSubtasks && !t.completed)));
    const subs: AsanaTaskWithMeta[] = [];
    await mapLimit(parents, CONCURRENCY, async (t) => { for await (const s of api.subtasks(t.gid)) if (!run.seen.has(s.gid)) { run.seen.add(s.gid); subs.push({ ...s, parent: s.parent ?? { gid: t.gid } }); } });
    for (let i = 0; i < subs.length; i += BATCH) touched.push(...(await processBatch(run, subs.slice(i, i + BATCH), depth + 1)));
  }
  return touched;
}

/**
 * A task can be deleted in Asana (or moved out of reach) between being listed and having its details read.
 * That must never stop the sync: the task is marked deleted, its records go on the next reprocess, and the run continues.
 */
async function fetchDetailsOrGone(run: RunCtx, t: Pick<AsanaTaskWithMeta, 'gid' | 'modified_at'>, want: { stories: boolean; entries: boolean }, mark = true): Promise<void> {
  try { await fetchTaskDetails(run.api, run.source, t, want, run.notes, mark); }
  catch (e) {
    if (!(e instanceof AsanaError) || ![403, 404].includes(e.status)) throw e;
    if (e.status === 404) await serialWrite(() => q('update asana_tasks set deleted = true where source = $1 and gid = $2', [run.source, t.gid]));
    if (run.notes.length < 20) run.notes.push(`task ${t.gid} ${e.status === 404 ? 'no longer exists in Asana: marked deleted' : 'is not readable (403): details skipped'}`);
  }
}

const COMMENT_REFRESH_MS = 15 * 60000;
/**
 * A new comment does not change a task's modified_at, so it is invisible to the "changed since" listing.
 * Tasks worked on since yesterday get their comments re-read here (at most every 15 minutes, 400 tasks).
 */
async function refreshRecentComments(run: RunCtx, enabled: Set<string>, sinceIso: string, sinceDate: string): Promise<string[]> {
  const { source } = run;
  const key = `comments_refresh:${source}`;
  const last = await getSyncState<{ at: string }>(key);
  if (last?.at && Date.now() - Date.parse(last.at) < COMMENT_REFRESH_MS) return [];
  const rows = await q<{ gid: string }>(`select t.gid from asana_tasks t where t.source = $1 and not t.deleted and t.effective_projects && $2 and not (t.gid = any($5))
      and (t.modified_at >= $3 or exists (select 1 from time_records r where r.source = t.source and r.task_gid = t.gid and r.work_date >= $4))
    order by t.modified_at desc nulls last limit 400`, [source, [...enabled], sinceIso, sinceDate, [...(run.fetched ?? [])]]);
  await mapLimit(rows, CONCURRENCY, async (t) => { run.progress.detailFetches++; await fetchDetailsOrGone(run, { gid: t.gid }, { stories: true, entries: false }, false); });
  await setSyncState(key, { at: new Date().toISOString(), tasks: rows.length });
  return rows.map((r) => r.gid);
}

/** One sync at a time per source, across every process (web "sync now", worker loop, single-process mode). */
/** A section called "For Review", whatever its capitals or spacing. */
export const isReviewSection = (name: string | null | undefined) => /^\s*for[\s_-]*review\s*$/i.test(name ?? '');

/**
 * What sits in each team board's "For Review" section, read from the section itself (dragging a task between
 * sections is not something a task list filtered by modification date can be trusted to show). The stored list for
 * a board is replaced only after the whole of it was read, so a failed read leaves the previous list in place.
 */
async function refreshReviewQueue(run: RunCtx): Promise<void> {
  const boards = await q<{ gid: string }>("select gid from projects where enabled and kind = 'team' and team_slug is not null");
  for (const board of boards) {
    try {
      const rows: unknown[][] = [];
      for await (const s of run.api.sections(board.gid)) {
        if (!isReviewSection(s.name)) continue;
        for await (const t of run.api.sectionTasks(s.gid)) {
          rows.push([run.source, board.gid, s.gid, s.name, t.gid, t.name ?? '', t.assignee?.gid ?? null, t.assignee?.name ?? null, !!t.completed, t.completed_at ?? null,
            (t.memberships ?? []).map((m) => m.project?.gid).filter((g): g is string => !!g), rows.length]);
        }
      }
      await tx(async (c) => {
        await c.query('delete from review_queue where source = $1 and project_gid = $2', [run.source, board.gid]);
        for (const r of rows) await c.query(`insert into review_queue (source, project_gid, section_gid, section_name, task_gid, task_name, assignee_gid, assignee_name, completed, completed_at, project_gids, position)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (source, project_gid, task_gid) do nothing`, r);
      });
    } catch (e) {
      if (e instanceof AsanaError && [400, 402, 403, 404].includes(e.status)) run.notes.push(`sections of project ${board.gid} could not be read (${e.status}): its For Review list was left as it was`); else throw e;
    }
  }
  await setSyncState(`review_queue:${run.source}`, { at: new Date().toISOString() });
}

async function withSyncLock<T>(source: DataSource, fn: () => Promise<T>): Promise<T | null> {
  const c = await getPool().connect();
  try {
    const got = (await c.query<{ ok: boolean }>('select pg_try_advisory_lock(4245, $1) as ok', [source === 'live' ? 1 : 2])).rows[0]?.ok;
    if (!got) return null;
    try { return await fn(); } finally { await c.query('select pg_advisory_unlock(4245, $1)', [source === 'live' ? 1 : 2]).catch(() => undefined); }
  } finally { c.release(); }
}

export interface SyncResult { source: DataSource; mode: string; tasks: number; requests: number; rateLimited: number; notes: string[]; ms: number; skipped?: boolean; unchangedSkipped?: number; detailFetches?: number }

/**
 * `full`: phases in priority order — (1) everything modified since the start of yesterday, including
 * old tasks worked on recently and subtasks found through search; (2) all open tasks, so upcoming work
 * is present even if untouched for months; (3) tasks completed within the backfill window.
 * `incremental`: only what changed since the last successful run (with a 10 minute overlap).
 * Every batch is stored, reprocessed and announced immediately, so dashboards fill in while it runs.
 */
export async function syncProjects(api: AsanaClient, source: DataSource, mode: 'full' | 'incremental'): Promise<SyncResult> {
  const t0 = Date.now();
  const out = await withSyncLock(source, async () => {
    const configs = await loadProjectConfigs();
    const projects = [...configs.values()].filter((p) => p.enabled).sort((a, b) => a.priority - b.priority);
    const enabled = new Set(projects.map((p) => p.gid));
    const { schedule } = await getSettings();
    const last = await getSyncState<{ at: string }>(`last_success:${source}`);
    const coverage = (await getSyncState<SyncCoverage>(`coverage:${source}`)) ?? {};
    const now = new Date();
    const yesterdayStart = new Date(zonedToUtc(addDays(localDateOf(t0, schedule.timezone), -1), 0, schedule.timezone)).toISOString();
    // Full pass: from the start of yesterday, or from the last successful run when that is older (after downtime),
    // so nothing changed in between is missed; never further back than the backfill window.
    const sinceLast = last?.at ? Math.min(Date.parse(last.at) - 10 * 60000, t0) : null;
    const floor = t0 - Math.max(2, config.syncCompletedSinceDays) * 86400000;
    const recentSince = mode === 'incremental' && sinceLast !== null ? new Date(sinceLast).toISOString()
      : new Date(Math.max(floor, Math.min(Date.parse(yesterdayStart), sinceLast ?? Infinity))).toISOString();
    const run: RunCtx = { api, source, totals: totalFieldGids(configs), seen: new Set(), notes: [], refreshSubtasks: mode === 'full', fetched: new Set(),
      progress: { state: 'fetching', mode, phase: 'recent', startedAt: now.toISOString(), updatedAt: now.toISOString(), tasksSeen: 0, tasksProcessed: 0, unchangedSkipped: 0, detailFetches: 0, requests: 0 } };
    let buffer: AsanaTaskWithMeta[] = [];
    const flush = async () => {
      if (!buffer.length) return;
      const batch = buffer; buffer = [];
      await saveProgress(run, { state: 'processing' });
      const touched = await processBatch(run, batch);
      await reprocess(source, touched);
      run.progress.tasksProcessed += touched.length;
      await saveProgress(run, { state: 'fetching' });
      await notifyChange('sync', { source, partial: true });
    };
    const take = async (t: AsanaTaskWithMeta) => { if (run.seen.has(t.gid)) return; run.seen.add(t.gid); run.progress.tasksSeen++; buffer.push(t); if (buffer.length >= BATCH) await flush(); };
    try {
      // ---- phase 1: recent activity (any state, any creation date)
      await saveProgress(run);
      for (const p of projects) for await (const t of api.projectTasks(p.gid, recentSince)) await take(t);
      await flush();
      try {
        const orphans: AsanaTaskWithMeta[] = [];
        for await (const s of api.subtasksModifiedSince(WORKSPACE_GID, recentSince)) {
          if (run.seen.has(s.gid)) continue;
          if (ownProjectGids(s).some((g) => enabled.has(g))) await take(s); else if (ownProjectGids(s).length === 0) orphans.push(s);
        }
        await flush();
        // subtasks with no project of their own: keep those whose ancestor chain is in scope
        const touched = orphans.length ? await syncDetached(run, orphans, enabled) : [];
        if (touched.length) { await reprocess(source, touched); run.progress.tasksProcessed += touched.length; }
        coverage.subtaskSearch = 'ok';
      } catch (e) {
        if (e instanceof AsanaError && [400, 402, 403, 404].includes(e.status)) { coverage.subtaskSearch = 'unavailable'; run.notes.push(`subtask search unavailable (${e.status}): subtasks outside projects are refreshed with their parent only`); } else throw e;
      }
      const commented = await refreshRecentComments(run, enabled, yesterdayStart, addDays(localDateOf(t0, schedule.timezone), -1));
      if (commented.length) { await reprocess(source, commented); run.progress.tasksProcessed += commented.length; }
      await refreshReviewQueue(run);
      Object.assign(coverage, { recentSince, recentAt: new Date().toISOString() });
      await setSyncState(`coverage:${source}`, coverage);
      await notifyChange('sync', { source, partial: mode === 'full' });

      if (mode === 'full') {
        // ---- phase 2: everything still open (current and upcoming work)
        await saveProgress(run, { phase: 'open' });
        for (const p of projects) for await (const t of api.projectTasks(p.gid, undefined, 'now')) await take(t);
        await flush();
        coverage.openAt = new Date().toISOString();
        await setSyncState(`coverage:${source}`, coverage);
        // ---- phase 3: completed work inside the backfill window
        const days = config.syncCompletedSinceDays;
        if (days > 0) {
          await saveProgress(run, { phase: 'backfill' });
          const since = new Date(t0 - days * 86400000).toISOString();
          for (const p of projects) for await (const t of api.projectTasks(p.gid, undefined, since)) await take(t);
          await flush();
        }
        Object.assign(coverage, { backfillAt: new Date().toISOString(), backfillDays: days });
        await setSyncState(`coverage:${source}`, coverage);
      }
      await saveProgress(run, { state: 'complete', phase: null });
      const result: SyncResult = { source, mode, tasks: run.seen.size, requests: api.requests, rateLimited: api.rateLimited, notes: run.notes, ms: Date.now() - t0, unchangedSkipped: run.progress.unchangedSkipped, detailFetches: run.progress.detailFetches };
      await setSyncState(`last_success:${source}`, { at: new Date(t0).toISOString(), ...result });
      await notifyChange('sync', { source });
      return result;
    } catch (e) {
      await saveProgress(run, { state: 'error', message: (e as Error).message.slice(0, 300) }).catch(() => undefined);
      throw e;
    }
  });
  return out ?? { source, mode, tasks: 0, requests: 0, rateLimited: 0, notes: ['another sync is already running'], ms: Date.now() - t0, skipped: true };
}

/** Tasks that are not in any project themselves: fetch missing ancestors, keep them only if the chain is in scope. */
async function syncDetached(run: RunCtx, tasks: AsanaTaskWithMeta[], enabled: Set<string>): Promise<string[]> {
  const { api, source } = run;
  const touched: string[] = [];
  for (const t of tasks) {
    const chain: AsanaTaskWithMeta[] = [];
    let parent = t.parent?.gid;
    let inScope = false;
    for (let i = 0; parent && i < 6; i++) {
      const row = (await q<{ effective_projects: string[] }>('select effective_projects from asana_tasks where source = $1 and gid = $2', [source, parent]))[0];
      if (row) { inScope = row.effective_projects.some((g) => enabled.has(g)); break; }
      const pt = await api.task(parent);
      if (!pt) break;
      chain.unshift(pt);
      if (ownProjectGids(pt).length) { inScope = ownProjectGids(pt).some((g) => enabled.has(g)); break; }
      parent = pt.parent?.gid;
    }
    if (!inScope) continue;
    for (const pt of chain) if (!run.seen.has(pt.gid)) { run.seen.add(pt.gid); touched.push(...(await processBatch(run, [pt]))); }
    if (!run.seen.has(t.gid)) { run.seen.add(t.gid); run.progress.tasksSeen++; touched.push(...(await processBatch(run, [t]))); }
  }
  return touched;
}

/** Webhook path: fetch only the affected tasks (plus missing ancestors and changed subtasks). */
export async function syncTasksByGid(api: AsanaClient, source: DataSource, gids: string[]): Promise<number> {
  const configs = await loadProjectConfigs();
  const now = new Date().toISOString();
  const run: RunCtx = { api, source, totals: totalFieldGids(configs), seen: new Set(), notes: [], refreshSubtasks: false, force: true,
    progress: { state: 'processing', mode: 'webhook', phase: 'webhook', startedAt: now, updatedAt: now, tasksSeen: 0, tasksProcessed: 0, unchangedSkipped: 0, detailFetches: 0, requests: 0 } };
  const touched: string[] = [];
  for (const gid of gids) {
    const t = await api.task(gid);
    if (!t) { await q('update asana_tasks set deleted = true where source = $1 and gid = $2', [source, gid]); touched.push(gid); continue; }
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
    for (const pt of chain) { run.seen.add(pt.gid); touched.push(...(await processBatch(run, [pt]))); }
    if (!run.seen.has(t.gid)) { run.seen.add(t.gid); touched.push(...(await processBatch(run, [t]))); }
  }
  await reprocess(source, touched);
  await setSyncState(`last_webhook:${source}`, { at: new Date().toISOString(), tasks: touched.length, requests: api.requests });
  await notifyChange('sync', { source });
  return new Set(touched).size;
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
  const tasks = await q<{ gid: string; name: string; notes: string | null; assignee_gid: string | null; completed: boolean; completed_at: Date | null; created_at_asana: Date | null; due_on: string | null; start_on: string | null; parent_gid: string | null; custom_fields: AsanaTaskData['custom_fields']; memberships: AsanaTaskData['memberships']; effective_projects: string[] }>(
    `select gid, name, notes, assignee_gid, completed, completed_at, created_at_asana, due_on, start_on, parent_gid, custom_fields, memberships, effective_projects from asana_tasks
     where source = $1 and not deleted ${gids ? 'and gid = any($2)' : ''}`, gids ? [source, gids] : [source]);
  const all = gids ?? tasks.map((t) => t.gid);
  const stories = await q<{ task_gid: string; gid: string; field_gid: string | null; created_by_gid: string | null; created_by_name: string | null; created_at: Date; new_value: string | null }>(
    'select task_gid, gid, field_gid, created_by_gid, created_by_name, created_at, new_value from field_stories where source = $1 and task_gid = any($2)', [source, all]);
  const entries = await q<{ task_gid: string; gid: string; duration_minutes: number | null; entered_on: string | null; created_by_gid: string | null; attributable_to_gid: string | null }>(
    'select task_gid, gid, duration_minutes, entered_on, created_by_gid, attributable_to_gid from native_time_entries where source = $1 and task_gid = any($2)', [source, all]);
  const comments = await q<{ task_gid: string; gid: string; created_by_gid: string | null; created_by_name: string | null; created_at: Date; text: string }>(
    'select task_gid, gid, created_by_gid, created_by_name, created_at, text from task_comments where source = $1 and task_gid = any($2)', [source, all]);
  const cBy = new Map<string, TaskComment[]>();
  for (const x of comments) {
    const list = cBy.get(x.task_gid) ?? [];
    list.push({ gid: x.gid, createdByGid: x.created_by_gid, createdByName: x.created_by_name, createdAt: x.created_at.getTime(), text: x.text });
    cBy.set(x.task_gid, list);
  }
  const decisions = await latestDecisions(source, all);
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
        completed_at: t.completed_at ? t.completed_at.toISOString() : null, created_at: t.created_at_asana ? t.created_at_asana.toISOString() : null, due_on: t.due_on, start_on: t.start_on, parent: t.parent_gid ? { gid: t.parent_gid } : null, custom_fields: t.custom_fields, memberships: t.memberships };
      const rows = buildTimeRecords(task, { projects, effectiveProjectGids: t.effective_projects, stories: sBy.get(t.gid) ?? [], comments: cBy.get(t.gid) ?? [], native: eBy.get(t.gid) ?? [], timezone: schedule.timezone, workdays: schedule.workdays });
      for (const r of rows) {
        keys.push(r.recordKey);
        count++;
        // A team lead's decision on this entry, while the time is still the one that was decided on.
        // Rejected time is not counted; an approval is carried along so nothing asks for it again.
        const approval = r.kind === 'asana_custom' ? applicable(decisions.get(r.recordKey), r.durationMinutes, r.rawTotal) : null;
        if (approval) {
          r.details = { ...r.details, approval };
          if (approval.decision === 'rejected' && r.countable) {
            r.countable = false; r.reasonCode = 'rejected'; r.startAt = null; r.endAt = null;
            r.reasonDetail = `Rejected by ${approval.by}${approval.note ? `: ${approval.note}` : ''}. Not counted.`;
          }
          // A lead counts another time than the one typed: that time is what counts, from the same Start ("2:00 → 4:00"
          // becomes "2:00 → 3:30"). What Asana holds stays in the raw values and beside it in the details.
          if (approval.decision === 'adjusted' && r.countable && approval.minutes !== undefined && r.durationMinutes !== null) {
            const spans = Array.isArray(r.details.intervals) ? (r.details.intervals as [number, number][]) : null;
            r.details = { ...r.details, originalMinutes: r.durationMinutes, originalEndAt: r.endAt, ...(spans ? { originalIntervals: spans } : {}) };
            r.durationMinutes = approval.minutes;
            const limit = approval.minutes * 60000;
            if (spans) { let left = limit; r.details.intervals = spans.map(([a, b]) => { const take = Math.max(0, Math.min(b - a, left)); left -= take; return [a, a + take] as [number, number]; }).filter(([a, b]) => b > a); }
            if (r.startAt !== null && r.endAt !== null && r.endAt - r.startAt > limit) r.endAt = r.startAt + limit;
          }
        }
        await c.query(`insert into time_records (source, record_key, kind, task_gid, person_gid, owner_gid, work_date, duration_minutes, raw_total, raw_start, raw_end, start_at, end_at,
            interval_minutes, discrepancy_minutes, parse_status, project_gid, field_gid, attribution_source, date_source, countable, reason_code, reason_detail, details, is_current, computed_at)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now())
          on conflict (source, record_key) do update set kind=excluded.kind, task_gid=excluded.task_gid, person_gid=excluded.person_gid, owner_gid=excluded.owner_gid, work_date=excluded.work_date,
            duration_minutes=excluded.duration_minutes, raw_total=excluded.raw_total, raw_start=excluded.raw_start, raw_end=excluded.raw_end, start_at=excluded.start_at, end_at=excluded.end_at,
            interval_minutes=excluded.interval_minutes, discrepancy_minutes=excluded.discrepancy_minutes, parse_status=excluded.parse_status, project_gid=excluded.project_gid, field_gid=excluded.field_gid,
            attribution_source=excluded.attribution_source, date_source=excluded.date_source, countable=excluded.countable, reason_code=excluded.reason_code, reason_detail=excluded.reason_detail,
            details=excluded.details, is_current=excluded.is_current, computed_at=now()`,
        [source, r.recordKey, r.kind, r.taskGid, r.personGid, r.ownerGid, r.workDate, r.durationMinutes, r.rawTotal, r.rawStart, r.rawEnd,
          r.startAt === null ? null : new Date(r.startAt), r.endAt === null ? null : new Date(r.endAt), r.intervalMinutes, r.discrepancyMinutes, r.parseStatus,
          r.projectGid, r.fieldGid, r.attributionSource, r.dateSource, r.countable, r.reasonCode, r.reasonDetail, JSON.stringify(r.details), r.isCurrent]);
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
