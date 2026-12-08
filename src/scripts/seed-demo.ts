import path from 'node:path';
import { closePool, migrate, q, q1, PROJECT_ROOT } from '../db.js';
import { DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT } from '../asana/defaults.js';
import { zonedToUtc } from '../lib/time.js';

/**
 * Demo seed: real project/field configuration, a fixture roster, journeys, and a few app sessions.
 * Asana tasks are NOT inserted here: they arrive through the real sync pipeline from fixtures/asana.
 * All demo rows use source = 'demo' and never mix with live data.
 */
process.env.ASANA_FIXTURES_DIR ??= path.join(PROJECT_ROOT, 'fixtures/asana');
await migrate(false);
const { apiFor, syncProjects } = await import('../asana/sync.js');

for (const p of [...DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT]) {
  await q(`insert into projects (gid, name, enabled, team_slug, priority, field_map, requirements, options) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (gid) do nothing`,
    [p.gid, p.name, p.enabled, p.teamSlug, p.priority, JSON.stringify(p.fieldMap), JSON.stringify(p.requirements), JSON.stringify(p.options)]);
}
const roster: [string, string, string][] = [
  ['Raha', 'data', '1209100000000001'], ['Omar', 'data', '1209100000000002'], ['Mona', 'data', '1209100000000003'],
  ['Zeinab', 'marketing', '1209100000000004'], ['Nour', 'marketing', '1209100000000006'],
  ['Islam', 'technical', '1209100000000005'], ['Ahmed', 'technical', '1209100000000007'], ['Youssef', 'technical', '1209100000000008'],
];
for (const [name, team, gid] of roster) {
  await q('insert into people (display_name, team_slug, asana_user_gid) values ($1,$2,$3) on conflict (asana_user_gid) do nothing', [name, team, gid]);
}
const journeys: [string, string, number, boolean][] = [
  ['Onboarding EN', 'en', 10, false], ['Payments EN', 'en', 20, false], ['Referral AR', 'ar', 5, false], ['Loyalty EN', 'en', 30, false],
  ['Win-back AR', 'ar', 15, false], ['Feedback EN', 'en', 40, false], ['Welcome AR', 'ar', 50, false], ['Legacy EN', 'en', 1, true],
];
for (const [name, lang, prio, done] of journeys) await q('insert into journeys (name, language, priority, completed) values ($1,$2,$3,$4) on conflict (name) do nothing', [name, lang, prio, done]);

const mgr = await q1<{ id: number }>(`insert into users (email, name, is_admin, active) values ('demo-manager@example.invalid', 'Demo manager', false, false)
  on conflict (email) do update set name = excluded.name returning id`);
const pid = async (n: string) => (await q1<{ id: number }>('select id from people where display_name = $1', [n]))?.id;
const tz = 'Asia/Riyadh';
const at = (d: string, hm: string) => { const [h, m] = hm.split(':').map(Number) as [number, number]; return new Date(zonedToUtc(d, h * 60 + m, tz)); };
const existing = await q1<{ n: number }>("select count(*)::int as n from work_sessions where source = 'demo'");
if (!existing?.n) {
  const sessions: [string, string, string, string, string | null, string][] = [
    ['Zeinab', '2026-11-29', '11:00', '12:30', '1209200000000011', 'Drafted journey copy'],
    ['Islam', '2026-11-29', '09:15', '12:45', null, 'Deploy pipeline review'],
    ['Nour', '2026-11-29', '14:00', '16:30', '1209200000000012', 'Brief with client'],
    ['Youssef', '2026-11-26', '09:00', '13:00', null, 'On-call'],
  ];
  for (const [name, d, s, e, task, note] of sessions) {
    const taskName = task ? (await q1<{ name: string }>("select name from asana_tasks where source='demo' and gid=$1", [task]))?.name ?? null : null;
    await q(`insert into work_sessions (source, person_id, task_gid, task_name, kind, started_at, ended_at, note, created_by) values ('demo',$1,$2,$3,'manual',$4,$5,$6,$7)`,
      [await pid(name), task, taskName, at(d, s), at(d, e), note, mgr?.id]);
  }
  await q(`insert into idle_records (source, person_id, started_at, ended_at, reason, recorded_by) values ('demo',$1,$2,$3,'No task assigned — waiting for client data',$4)`,
    [await pid('Omar'), at('2026-11-29', '14:00'), at('2026-11-29', '15:00'), mgr?.id]);
}
const api = await apiFor('demo');
if (api) {
  const r = await syncProjects(api, 'demo', 'full');
  console.log(`demo sync: ${r.tasks} tasks via ${r.requests} fixture requests`);
}
await q("update work_sessions s set task_name = t.name from asana_tasks t where s.source = 'demo' and t.source = 'demo' and t.gid = s.task_gid and s.task_name is null");
console.log('demo seed complete');
await closePool();
