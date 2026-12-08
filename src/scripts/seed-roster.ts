import { readFileSync } from 'node:fs';
import path from 'node:path';
import { closePool, migrate, q, q1, PROJECT_ROOT } from '../db.js';
import { DEFAULT_SCHEDULE } from '../lib/schedule.js';
import { setSetting } from '../services/settings.js';

/** Idempotent: upserts the real roster (by Asana user GID) and, with --live, switches the app to Live data. */
export async function seedRoster(file = path.join(PROJECT_ROOT, 'deploy/roster.json')) {
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  // Who decides flagged time and who sees every team are set when a person is first created (a fresh install, where the
  // old one-off migrations found nobody to update); afterwards they belong to Settings and are never overwritten here.
  const approves = (doc.approves as Record<string, string[]> | undefined) ?? {};
  const seesAll = new Set((doc.seesAll as string[] | undefined) ?? []);
  const upsert = (name: string, team: string | null, gid: string) => q(`insert into people (display_name, team_slug, asana_user_gid, active, approves_teams, sees_all) values ($1, $2, $3, true, $4, $5)
    on conflict (asana_user_gid) do update set display_name = excluded.display_name, team_slug = excluded.team_slug, active = true`, [name, team, gid, approves[gid] ?? [], seesAll.has(gid)]);
  let n = 0;
  for (const team of ['marketing', 'technical', 'data']) {
    for (const [name, gid] of (doc[team] as [string, string][] | undefined) ?? []) { await upsert(name, team, gid); n++; }
  }
  // project manager / team leads who log no task time: on the roster (for their account) but in no team
  for (const [name, gid] of (doc.managers as [string, string][] | undefined) ?? []) { await upsert(name, null, gid); n++; }
  // the company's timezone, when no schedule has been saved yet
  if (typeof doc.timezone === 'string' && !(await q1('select 1 from settings where key = $1', ['schedule']))) await setSetting('schedule', { ...DEFAULT_SCHEDULE, timezone: doc.timezone });
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]).includes('seed-roster')) {
  await migrate(false);
  const n = await seedRoster();
  if (process.argv.includes('--live')) await setSetting('dataMode', 'live');
  console.log(`roster: ${n} people${process.argv.includes('--live') ? ', data mode: live' : ''}`);
  await closePool();
}
