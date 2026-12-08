import type { AsanaTaskData } from './normalize.js';

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; headers: { get(name: string): string | null }; json(): Promise<unknown>; text(): Promise<string> }>;

export class AsanaError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export const TASK_FIELDS = [
  'name', 'notes', 'assignee.name', 'assignee.email', 'completed', 'completed_at', 'created_at', 'due_on', 'start_on', 'parent.name', 'permalink_url', 'modified_at',
  'memberships.project.name', 'custom_fields.name', 'custom_fields.type', 'custom_fields.resource_subtype', 'custom_fields.display_value',
  'custom_fields.text_value', 'custom_fields.number_value', 'custom_fields.enum_value.name', 'num_subtasks', 'actual_time_minutes',
].join(',');
const STORY_FIELDS = 'created_at,created_by.name,resource_subtype,custom_field.name,new_text_value,new_value,text';
const ENTRY_FIELDS = 'duration_minutes,entered_on,created_by.name,attributable_to.name,created_at';

export interface AsanaStory { gid: string; created_at: string; created_by?: { gid: string; name?: string } | null; resource_subtype?: string; custom_field?: { gid: string; name?: string } | null; new_text_value?: string | null; new_value?: unknown; text?: string | null }
export interface AsanaTimeEntry { gid: string; duration_minutes?: number | null; entered_on?: string | null; created_by?: { gid: string; name?: string } | null; attributable_to?: { gid: string; name?: string } | null }
export interface AsanaTaskWithMeta extends AsanaTaskData { num_subtasks?: number; actual_time_minutes?: number | null }

export interface ClientOptions {
  fetch: FetchLike;
  baseUrl: string;
  getToken: () => Promise<string>;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Asana writes are disabled by default. Webhook registration is allowed separately. */
  allowWrites?: boolean;
  onRequest?: (method: string, path: string) => void;
  /** Per-request timeout; a timed-out request is retried like a 5xx. */
  timeoutMs?: number;
}

export class AsanaClient {
  requests = 0;
  rateLimited = 0;
  networkRetries = 0;
  constructor(private o: ClientOptions) {}

  private async request<T>(method: string, path: string, body?: unknown, kind: 'read' | 'webhook' = 'read'): Promise<T> {
    if (method !== 'GET' && kind !== 'webhook' && !this.o.allowWrites) throw new AsanaError(`Asana writes are disabled (${method} ${path})`, 0);
    const sleep = this.o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const max = this.o.maxRetries ?? 5;
    for (let attempt = 0; ; attempt++) {
      this.requests++;
      this.o.onRequest?.(method, path);
      let res: Awaited<ReturnType<FetchLike>>;
      try {
        res = await this.o.fetch(`${this.o.baseUrl}${path}`, {
          method,
          headers: { Authorization: `Bearer ${await this.o.getToken()}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify({ data: body }) : undefined,
          signal: AbortSignal.timeout(this.o.timeoutMs ?? 30000),
        });
      } catch (e) {
        // network error or timeout: retry reads with backoff; never blindly retry a non-GET
        if (method !== 'GET' || attempt >= max) throw new AsanaError(`Asana request failed after ${attempt + 1} attempts (${(e as Error).name}): ${path.split('?')[0]}`, 0);
        this.networkRetries++;
        await sleep(Math.min(30000, 500 * 2 ** attempt));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        if (res.status === 429) this.rateLimited++;
        if (attempt >= max) throw new AsanaError(`Asana ${res.status} after ${attempt + 1} attempts: ${path}`, res.status);
        const retryAfter = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : Math.min(30000, 500 * 2 ** attempt);
        await sleep(wait);
        continue;
      }
      if (res.status === 404) throw new AsanaError(`not found: ${path}`, 404);
      if (res.status >= 400) throw new AsanaError(`Asana ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status);
      return (await res.json()) as T;
    }
  }

  async *paginate<T>(path: string, params: Record<string, string>): AsyncGenerator<T> {
    let offset: string | undefined;
    for (let page = 0; page < 10000; page++) {
      const qs = new URLSearchParams({ ...params, limit: '100', ...(offset ? { offset } : {}) });
      const r = await this.request<{ data: T[]; next_page?: { offset: string } | null }>('GET', `${path}?${qs}`);
      for (const item of r.data) yield item;
      offset = r.next_page?.offset;
      if (!offset) return;
    }
  }

  projectTasks(projectGid: string, modifiedSince?: string, completedSince?: string) {
    return this.paginate<AsanaTaskWithMeta>('/tasks', { project: projectGid, opt_fields: TASK_FIELDS, ...(modifiedSince ? { modified_since: modifiedSince } : {}), ...(completedSince ? { completed_since: completedSince } : {}) });
  }
  /**
   * Subtasks modified since a moment, across the workspace (Asana search API, paid workspaces only).
   * Project task lists only return a project's own tasks, so a subtask that is not itself in a project
   * is invisible to them; this closes that gap. Search has no offset paging: walk forward by modified_at.
   */
  async *subtasksModifiedSince(workspaceGid: string, sinceIso: string): AsyncGenerator<AsanaTaskWithMeta> {
    let after = sinceIso;
    const seen = new Set<string>();
    for (let page = 0; page < 200; page++) {
      const qs = new URLSearchParams({ 'modified_at.after': after, is_subtask: 'true', sort_by: 'modified_at', sort_ascending: 'true', limit: '100', opt_fields: TASK_FIELDS });
      const r = await this.request<{ data: AsanaTaskWithMeta[] }>('GET', `/workspaces/${workspaceGid}/tasks/search?${qs}`);
      let fresh = 0;
      for (const t of r.data) { if (seen.has(t.gid)) continue; seen.add(t.gid); fresh++; yield t; }
      const last = r.data[r.data.length - 1]?.modified_at;
      if (r.data.length < 100 || !last || fresh === 0) return;
      after = last;
    }
  }
  /** The sections (columns) of a project, in board order. */
  sections(projectGid: string) { return this.paginate<{ gid: string; name: string }>(`/projects/${projectGid}/sections`, { opt_fields: 'name' }); }
  /** The tasks sitting in one section, in the order the section shows them. */
  sectionTasks(sectionGid: string) {
    return this.paginate<{ gid: string; name: string; assignee?: { gid: string; name?: string } | null; completed?: boolean; completed_at?: string | null; memberships?: { project?: { gid: string } | null }[] }>(
      `/sections/${sectionGid}/tasks`, { opt_fields: 'name,assignee.name,completed,completed_at,memberships.project.gid' });
  }
  subtasks(taskGid: string) { return this.paginate<AsanaTaskWithMeta>(`/tasks/${taskGid}/subtasks`, { opt_fields: TASK_FIELDS }); }
  stories(taskGid: string) { return this.paginate<AsanaStory>(`/tasks/${taskGid}/stories`, { opt_fields: STORY_FIELDS }); }
  timeEntries(taskGid: string) { return this.paginate<AsanaTimeEntry>(`/tasks/${taskGid}/time_tracking_entries`, { opt_fields: ENTRY_FIELDS }); }
  customFieldSettings(projectGid: string) {
    return this.paginate<{ custom_field?: { gid: string; name?: string; type?: string; resource_subtype?: string } }>(`/projects/${projectGid}/custom_field_settings`, { opt_fields: 'custom_field.name,custom_field.type,custom_field.resource_subtype' });
  }
  async task(gid: string): Promise<AsanaTaskWithMeta | null> {
    try { return (await this.request<{ data: AsanaTaskWithMeta }>('GET', `/tasks/${gid}?opt_fields=${TASK_FIELDS}`)).data; }
    catch (e) { if (e instanceof AsanaError && e.status === 404) return null; throw e; }
  }
  /** Sets custom field values on a task (text: the string or null; enum: the option's gid). Refused unless writes are on. */
  async updateTaskFields(gid: string, customFields: Record<string, string | null>) {
    return (await this.request<{ data: AsanaTaskWithMeta }>('PUT', `/tasks/${gid}`, { custom_fields: customFields })).data;
  }
  async customField(gid: string) {
    return (await this.request<{ data: { gid: string; enum_options?: { gid: string; name: string; enabled?: boolean }[] } }>('GET', `/custom_fields/${gid}?opt_fields=enum_options.name,enum_options.enabled`)).data;
  }
  async project(gid: string) { return (await this.request<{ data: { gid: string; name: string } }>('GET', `/projects/${gid}?opt_fields=name`)).data; }
  async me() { return (await this.request<{ data: { gid: string; name: string; workspaces?: { gid: string; name: string }[] } }>('GET', '/users/me?opt_fields=name,workspaces.name')).data; }
  async createWebhook(resource: string, target: string) {
    return (await this.request<{ data: { gid: string } }>('POST', '/webhooks', { resource, target, filters: [{ resource_type: 'task' }, { resource_type: 'story' }] }, 'webhook')).data;
  }
}
