import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { FetchLike } from './client.js';

interface FixtureDoc {
  me: unknown;
  projects: { gid: string; name: string; custom_field_settings: unknown[] }[];
  tasks: { gid: string; parent?: { gid: string } | null; memberships?: { project?: { gid: string } | null }[]; modified_at?: string; completed_at?: string | null }[];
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
    if ((m = /^\/projects\/(\w+)\/custom_field_settings$/.exec(p))) return page(doc.projects.find((x) => x.gid === m?.[1])?.custom_field_settings ?? []);
    if ((m = /^\/projects\/(\w+)$/.exec(p))) {
      const pr = doc.projects.find((x) => x.gid === m?.[1]);
      return pr ? json(200, { data: { gid: pr.gid, name: pr.name } }) : json(404, { errors: [{ message: 'Not found' }] });
    }
    return json(404, { errors: [{ message: `fixture has no route for ${p}` }] });
  };
}
