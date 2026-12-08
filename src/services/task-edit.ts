import { q, q1 } from '../db.js';
import { config } from '../config.js';
import { AsanaClient, AsanaError } from '../asana/client.js';
import { createFixtureFetch } from '../asana/fixture-fetch.js';
import { applicableProjects, findField, parseFieldClock, rawFieldValue, type AsanaCustomField, type FieldKey, type ProjectConfig } from '../asana/normalize.js';
import { apiFor, loadProjectConfigs, syncTasksByGid } from '../asana/sync.js';
import { getUserAccessToken } from '../asana/oauth.js';
import { parseDuration, parseEstimate } from '../lib/duration.js';
import { getSettings, getSyncState, setSyncState, type DataSource } from './settings.js';

/**
 * A team member edits the time fields and the status of THEIR OWN task, in Asana, as themselves.
 * Rules: off until an admin switches Asana writes on; only the assignee, never anyone else (not even an admin);
 * only what changed is sent, exactly as typed; a value changed in Asana since the form was opened is never overwritten;
 * the same submission is written once; every attempt is recorded in `asana_writes`.
 */
export const EDITABLE: FieldKey[] = ['start_time', 'end_time', 'total_time', 'estimated_time', 'status'];
export interface EditableField { key: FieldKey; gid: string; raw: string | null; isEnum: boolean }
export interface EnumOption { gid: string; name: string }
export type EditOutcome =
  | { status: 'ok' | 'nochange' }
  | { status: 'forbidden' | 'invalid' | 'conflict' | 'not_connected' | 'failed'; message: string };

const norm = (v: string | null | undefined) => (v ?? '').trim();

/** The task's editable fields, each matched by the GID its project maps (never by name). */
export function editableFields(customFields: AsanaCustomField[], effectiveProjects: string[], projects: Map<string, ProjectConfig>): EditableField[] {
  const applicable = applicableProjects(effectiveProjects, projects);
  const task = { gid: '', name: '', custom_fields: customFields };
  const out: EditableField[] = [];
  for (const key of EDITABLE) {
    const present = [...new Set(applicable.map((p) => p.fieldMap[key]).filter((g): g is string => !!g))].map((gid) => ({ gid, cf: findField(task, gid) })).filter((x) => !!x.cf);
    // a task in two projects can carry two Total time fields: the filled one is the one being used
    const chosen = present.find((x) => norm(rawFieldValue(x.cf)) !== '') ?? present[0];
    if (chosen?.cf) out.push({ key, gid: chosen.gid, raw: rawFieldValue(chosen.cf), isEnum: (chosen.cf.resource_subtype ?? chosen.cf.type) === 'enum' });
  }
  return out;
}

/** The Asana client that acts as this user: their own connection in live mode, the fixture in demo mode. */
export async function apiForUser(source: DataSource, userId: number): Promise<AsanaClient | null> {
  const { asanaWritesEnabled } = await getSettings();
  if (source === 'demo') {
    if (!config.asanaFixturesDir) return null;
    return new AsanaClient({ fetch: createFixtureFetch(config.asanaFixturesDir, { pageSize: 100 }), baseUrl: 'https://fixture.invalid/api/1.0', getToken: async () => 'fixture', sleep: async () => undefined, allowWrites: asanaWritesEnabled });
  }
  if (!(await getUserAccessToken(userId).catch(() => null))) return null;
  return new AsanaClient({ fetch: fetch as unknown as ConstructorParameters<typeof AsanaClient>[0]['fetch'], baseUrl: config.asanaBaseUrl, getToken: async () => (await getUserAccessToken(userId)) ?? '', allowWrites: asanaWritesEnabled });
}

/** The choices of an enum field (Status), read with the user's connection and kept for six hours. */
export async function enumOptions(api: AsanaClient | null, source: DataSource, fieldGid: string): Promise<EnumOption[]> {
  const key = `enum_options:${source}:${fieldGid}`;
  const cached = await getSyncState<{ at: string; options: EnumOption[] }>(key);
  if (cached && Date.now() - Date.parse(cached.at) < 6 * 3600000) return cached.options;
  if (!api) return cached?.options ?? [];
  try {
    const f = await api.customField(fieldGid);
    const options = (f.enum_options ?? []).filter((o) => o.enabled !== false).map((o) => ({ gid: o.gid, name: o.name }));
    await setSyncState(key, { at: new Date().toISOString(), options });
    return options;
  } catch { return cached?.options ?? []; }
}

function problem(key: FieldKey, value: string, bare: 'auto' | 'minutes' | 'hours'): string | null {
  if (norm(value) === '') return null; // clearing a field is allowed
  if (key === 'start_time' || key === 'end_time') return parseFieldClock(value).status === 'ok' ? null : `"${value}" is not a time (for example 3:55 PM)`;
  if (key === 'total_time') return ['ok', 'zero'].includes(parseDuration(value, bare).status) ? null : `"${value}" is not a duration (for example 1h 30m or 45)`;
  if (key === 'estimated_time') return ['ok', 'zero'].includes(parseEstimate(value, bare).status) ? null : `"${value}" is not a duration (for example 1h or 30 min)`;
  return null;
}

export async function editOwnTask(a: { source: DataSource; user: { id: number; name: string; person_id: number | null }; taskGid: string; values: Partial<Record<FieldKey, string>>; seen: Partial<Record<FieldKey, string>>; key: string }): Promise<EditOutcome> {
  const settings = await getSettings();
  if (!settings.asanaWritesEnabled) return { status: 'forbidden', message: 'Editing Asana from the app is switched off' };
  const task = await q1<{ gid: string; assignee_gid: string | null; custom_fields: AsanaCustomField[]; effective_projects: string[] }>(
    'select gid, assignee_gid, custom_fields, effective_projects from asana_tasks where source = $1 and gid = $2 and not deleted', [a.source, a.taskGid]);
  const me = a.user.person_id ? await q1<{ asana_user_gid: string | null }>('select asana_user_gid from people where id = $1 and active', [a.user.person_id]) : null;
  if (!task || !me?.asana_user_gid || task.assignee_gid !== me.asana_user_gid) return { status: 'forbidden', message: 'You can only edit your own tasks' };
  if (!/^[\w-]{3,80}$/.test(a.key)) return { status: 'invalid', message: 'missing form key' };

  // the same form sent twice is answered from the record of the first time
  const earlier = await q1<{ status: string; error: string | null }>('select status, error from asana_writes where user_id = $1 and idempotency_key = $2', [a.user.id, a.key]);
  if (earlier) return earlier.status === 'ok' ? { status: 'ok' } : { status: earlier.status as 'conflict' | 'failed', message: earlier.error ?? earlier.status };

  const projects = await loadProjectConfigs();
  const bare = applicableProjects(task.effective_projects, projects)[0]?.options.bareUnit ?? 'minutes';
  const api = await apiForUser(a.source, a.user.id);
  if (!api) return { status: 'not_connected', message: 'Connect your Asana account first' };

  // what Asana holds right now, read as the user
  let current;
  try { current = await api.task(a.taskGid); } catch (e) { return { status: 'failed', message: `Asana could not be read: ${(e as Error).message.slice(0, 200)}` }; }
  if (!current) return { status: 'failed', message: 'The task no longer exists in Asana' };
  if (current.assignee?.gid !== me.asana_user_gid) return { status: 'forbidden', message: 'The task is no longer assigned to you in Asana' };
  const fields = editableFields(current.custom_fields ?? [], task.effective_projects, projects);

  const payload: Record<string, string | null> = {}; const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const f of fields) {
    const wanted = a.values[f.key];
    if (wanted === undefined || norm(wanted) === norm(f.raw)) continue;
    const bad = problem(f.key, wanted, bare);
    if (bad) return { status: 'invalid', message: bad };
    if (norm(a.seen[f.key]) !== norm(f.raw)) {
      const message = `${f.key} was changed in Asana to "${f.raw ?? ''}" after you opened the form. Reload and try again.`;
      await record(a, 'conflict', { [f.key]: { from: f.raw, to: norm(wanted) || null } }, message);
      return { status: 'conflict', message };
    }
    if (f.isEnum) {
      if (norm(wanted) === '') return { status: 'invalid', message: 'Choose a status' };
      const opt = (await enumOptions(api, a.source, f.gid)).find((o) => o.name.toLowerCase() === norm(wanted).toLowerCase());
      if (!opt) return { status: 'invalid', message: `"${wanted}" is not one of the status choices` };
      payload[f.gid] = opt.gid; changes[f.key] = { from: f.raw, to: opt.name };
    } else { payload[f.gid] = norm(wanted) || null; changes[f.key] = { from: f.raw, to: norm(wanted) || null }; }
  }
  if (!Object.keys(payload).length) return { status: 'nochange' };

  try { await api.updateTaskFields(a.taskGid, payload); }
  catch (e) {
    const message = e instanceof AsanaError ? e.message.slice(0, 300) : 'Asana did not accept the change';
    await record(a, 'failed', changes, message);
    return { status: 'failed', message };
  }
  await record(a, 'ok', changes, null);
  // bring the dashboard up to date at once (read with the app's own connection when there is one)
  const reader = (await apiFor(a.source).catch(() => null)) ?? api;
  await syncTasksByGid(reader, a.source, [a.taskGid]).catch(() => undefined);
  return { status: 'ok' };
}

async function record(a: { source: DataSource; user: { id: number; name: string }; taskGid: string; key: string }, status: 'ok' | 'conflict' | 'failed', changes: unknown, error: string | null) {
  await q(`insert into asana_writes (source, user_id, user_name, task_gid, idempotency_key, status, changes, error) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (user_id, idempotency_key) do nothing`,
    [a.source, a.user.id, a.user.name, a.taskGid, a.key, status, JSON.stringify(changes), error]);
}
