/* eslint-disable @typescript-eslint/no-explicit-any -- one-off pull script over loosely typed Asana JSON */
// Usage: NODE_USE_ENV_PROXY=1 OUT_DIR=./out npx tsx artifact/asana-pull.mts 2026-10-15T00:00:00Z
// Auth: Authorization header is injected by the session proxy (never put a token in this file).
// Read-only pull of recent Yammak + Data Tasks tasks into the artifact's row format.
import { writeFileSync } from 'node:fs';
const B = 'https://app.asana.com/api/1.0';
const OUT = process.env.OUT_DIR || '.';
const PROJ: Record<string, string> = { '1210182543396088': 'yammak', '1203264719876738': 'data' };
const TT = ['1220654123082988', '1220663920902334'];
const KEEP = new Set([...TT, '1208071392530748', '1209261269888418', '1220662028593887', '1204601663373271', '1208086853596939']);
const SINCE = process.argv[2] || '2026-10-15T00:00:00Z';
let calls = 0;
async function get(path: string): Promise<any> {
  for (let i = 0; ; i++) {
    calls++; const r = await fetch(B + path, { headers: { Authorization: 'Bearer proxy-injected' } });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, (Number(r.headers.get('retry-after')) || 2 ** i) * 1000)); if (i < 6) continue; }
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  }
}
async function* pages(path: string) { let off = ''; for (;;) { const j = await get(path + (path.includes('?') ? '&' : '?') + 'limit=100' + (off ? '&offset=' + off : '')); yield* j.data; off = j.next_page?.offset; if (!off) return; } }
const F = 'name,notes,assignee.name,assignee.email,completed,completed_at,parent.name,memberships.project.name,custom_fields.name,custom_fields.resource_subtype,custom_fields.display_value,custom_fields.text_value,custom_fields.enum_value.name,modified_at';
const tasks = new Map<string, any>();
for (const [gid] of Object.entries(PROJ)) for await (const t of pages(`/tasks?project=${gid}&completed_since=${SINCE}&opt_fields=${F}`)) tasks.set(t.gid, t);
const rows: any[] = []; const people = new Map<string, Set<string>>();
for (const t of tasks.values()) {
  const projects = [...new Set((t.memberships || []).map((m: any) => PROJ[m.project?.gid]).filter(Boolean))];
  const f: Record<string, string | null> = {};
  for (const c of t.custom_fields || []) if (KEEP.has(c.gid)) f[c.name] = c.resource_subtype === 'text' ? (c.text_value ?? null) : (c.display_value ?? null);
  const ent: Record<string, { by: string | null; at: string }> = {};
  const hasTotal = (t.custom_fields || []).some((c: any) => TT.includes(c.gid) && c.text_value && c.text_value.trim());
  if (hasTotal) {
    for await (const s of pages(`/tasks/${t.gid}/stories?opt_fields=created_at,created_by.name,resource_subtype,custom_field.name`)) {
      if (!s.resource_subtype?.includes('custom_field') || !TT.includes(s.custom_field?.gid)) continue;
      ent[s.custom_field.name] = { by: s.created_by?.name ?? null, at: s.created_at }; // stories are oldest→newest: keep latest
    }
  }
  const who = t.assignee?.name; for (const n of [who, ...Object.values(ent).map((x) => x.by)]) if (n) { if (!people.has(n)) people.set(n, new Set()); for (const p of projects) people.get(n)!.add(p as string); }
  rows.push({ id: t.gid, name: t.name, projects, assignee: who || '', email: t.assignee?.email || '', completedAt: t.completed_at || null, notes: (t.notes || '').slice(0, 800), parent: t.parent?.name || '', f, ent });
}
writeFileSync(`${OUT}/rows.json`, JSON.stringify(rows));
writeFileSync(`${OUT}/people.json`, JSON.stringify([...people].map(([n, ps]) => ({ name: n, projects: [...ps] }))));
const withTotal = rows.filter((r) => Object.keys(r.ent).length).length;
console.log(JSON.stringify({ since: SINCE, tasks: rows.length, withTotalTimeStories: withTotal, people: people.size, apiCalls: calls, bytes: JSON.stringify(rows).length }));
