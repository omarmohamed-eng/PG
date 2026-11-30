import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FetchLike } from './client.js';

interface FixtureDoc {
  me: unknown;
  projects: { gid: string; name: string; custom_field_settings: unknown[] }[];
  tasks: { gid: string; parent?: { gid: string } | null; memberships?: { project?: { gid: string } | null; section?: { gid: string; name: string } | null }[]; modified_at?: string; completed_at?: string | null; assignee?: unknown;
    custom_fields?: { gid: string; name?: string; type?: string; text_value?: string | null; display_value?: string | null; enum_value?: { gid: string; name: string } | null }[] }[];
  stories: Record<string, unknown[]>;
  time_entries: Record<string, unknown[]>;
}

/**
 * A fetch() that serves fixture data with Asana's URL shapes and offset pagination, so the real
 * AsanaClient + sync code path is exercised without network access. Reloads the file per request
 * (lets tests and the demo worker see edits). Can inject one 429 to exercise retry handling.
 */
export function createFixtureFetch(dir: string, opts: { pageSize?: number; fail429Once?: boolean; log?: string[] } = {}): FetchLike {
  const pageSize = opts.pageSize ?? 2;
  let pending429 = !!opts.fail429Once;
  const load = (): FixtureDoc => JSON.parse(readFileSync(path.join(dir, 'asana.json'), 'utf8')) as FixtureDoc;
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, json: async () => body, text: async () => JSON.stringify(body),
  });
  return async (url, init) => {
    const u = new URL(url);
    const p = u.pathname.replace(/^.*\/api\/1\.0/, '');
    opts.log?.push(`${init?.method ?? 'GET'} ${p}`);
    if (pending429) { pending429 = false; return json(429, { errors: [{ message: 'rate limited' }] }, { 'retry-after': '0.01' }); }
    if ((init?.method ?? 'GET') !== 'GET') {
      if (p === '/webhooks') return json(201, { data: { gid: `fixture-webhook-${Date.now()}` } });
      // PUT /tasks/{gid} with custom_fields: applied to the fixture file the way Asana does it — the value changes,
      // modified_at moves, and one "changed" story is written per field by the task's assignee.
      const put = (init?.method === 'PUT' && /^\/tasks\/(\w+)$/.exec(p)) || null;
      if (put) {
        const doc = load();
        const t = doc.tasks.find((x) => x.gid === put[1]);
        if (!t) return json(404, { errors: [{ message: 'Not found' }] });
        const wanted = ((JSON.parse(init?.body ?? '{}') as { data?: { custom_fields?: Record<string, string | null> } }).data?.custom_fields) ?? {};
        const now = new Date().toISOString();
        for (const [gid, value] of Object.entries(wanted)) {
          const f = t.custom_fields?.find((x) => x.gid === gid);
          if (!f) return json(400, { errors: [{ message: `custom field ${gid} is not on this task` }] });
          const story: Record<string, unknown> = { gid: `s-w-${gid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, resource_type: 'story', created_at: now, created_by: t.assignee ?? null, custom_field: { gid, name: f.name } };
          if (f.type === 'enum') { const name = value ? value.slice(gid.length + 1) : null; f.enum_value = value && name ? { gid: value, name } : null; f.display_value = name; Object.assign(story, { resource_subtype: 'enum_custom_field_changed', new_enum_value: f.enum_value }); }
          else { f.text_value = value; f.display_value = value; Object.assign(story, { resource_subtype: 'text_custom_field_changed', new_text_value: value }); }
          (doc.stories[t.gid] ??= []).push(story);
        }
        t.modified_at = now;
        writeFileSync(path.join(dir, 'asana.json'), JSON.stringify(doc));
        return json(200, { data: t });
      }
      return json(403, { errors: [{ message: 'fixture is read-only' }] });
    }
    const doc = load();
    const page = <T>(items: T[]) => {
      const offset = Number(u.searchParams.get('offset') ?? '0');
      const size = Math.min(pageSize, Number(u.searchParams.get('limit') ?? '100'));
      const slice = items.slice(offset, offset + size);
      return json(200, { data: slice, next_page: offset + size < items.length ? { offset: String(offset + size), path: p } : null });
    };
    let m: RegExpExecArray | null;
    if (p === '/users/me') return json(200, { data: doc.me });
    if (p === '/tasks') {
      const proj = u.searchParams.get('project');
      const since = u.searchParams.get('modified_since');
      const cs = u.searchParams.get('completed_since');
      return page(doc.tasks.filter((t) => t.memberships?.some((x) => x.project?.gid === proj) && (!since || (t.modified_at ?? '') >= since) && (!cs || !t.completed_at || t.completed_at >= cs)));
    }
    if (/^\/workspaces\/\w+\/tasks\/search$/.test(p)) {
      const after = u.searchParams.get('modified_at.after') ?? '';
      const subs = doc.tasks.filter((t) => !!t.parent?.gid && (t.modified_at ?? '') > after).sort((a, b) => (a.modified_at ?? '').localeCompare(b.modified_at ?? ''));
      return json(200, { data: subs.slice(0, Number(u.searchParams.get('limit') ?? '100')) });
    }
    if ((m = /^\/tasks\/(\w+)\/subtasks$/.exec(p))) return page(doc.tasks.filter((t) => t.parent?.gid === m?.[1]));
    if ((m = /^\/tasks\/(\w+)\/stories$/.exec(p))) return page(doc.stories[m[1] as string] ?? []);
    if ((m = /^\/tasks\/(\w+)\/time_tracking_entries$/.exec(p))) return page(doc.time_entries[m[1] as string] ?? []);
    if ((m = /^\/tasks\/(\w+)$/.exec(p))) {
      const t = doc.tasks.find((x) => x.gid === m?.[1]);
      return t ? json(200, { data: t }) : json(404, { errors: [{ message: 'Not found' }] });
    }
    if ((m = /^\/custom_fields\/(\w+)$/.exec(p))) {
      // the choices of an enum field: the usual status names plus any other value the fixture's tasks use
      const gid = m[1] as string;
      const used = doc.tasks.flatMap((t) => t.custom_fields ?? []).filter((f) => f.gid === gid && f.enum_value?.name).map((f) => f.enum_value?.name as string);
      const names = [...new Set(['Not Started', 'In Progress', 'For Review', 'Done', ...used])];
      return json(200, { data: { gid, enum_options: names.map((name) => ({ gid: `${gid}-${name}`, name, enabled: true })) } });
    }
    // sections live on the tasks' memberships in the fixture: a project's sections are the ones its tasks sit in
    if ((m = /^\/projects\/(\w+)\/sections$/.exec(p))) {
      const seen = new Map<string, { gid: string; name: string }>();
      for (const t of doc.tasks) for (const x of t.memberships ?? []) if (x.project?.gid === m[1] && x.section) seen.set(x.section.gid, x.section);
      return page([...seen.values()]);
    }
    if ((m = /^\/sections\/(\w+)\/tasks$/.exec(p))) return page(doc.tasks.filter((t) => t.memberships?.some((x) => x.section?.gid === m?.[1])));
    if ((m = /^\/projects\/(\w+)\/custom_field_settings$/.exec(p))) return page(doc.projects.find((x) => x.gid === m?.[1])?.custom_field_settings ?? []);
    if ((m = /^\/projects\/(\w+)$/.exec(p))) {
      const pr = doc.projects.find((x) => x.gid === m?.[1]);
      return pr ? json(200, { data: { gid: pr.gid, name: pr.name } }) : json(404, { errors: [{ message: 'Not found' }] });
    }
    return json(404, { errors: [{ message: `fixture has no route for ${p}` }] });
  };
}
