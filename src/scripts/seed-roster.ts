import { readFileSync } from 'node:fs';
import path from 'node:path';
import { closePool, migrate, q, PROJECT_ROOT } from '../db.js';
import { setSetting } from '../services/settings.js';

/** Idempotent: upserts the real roster (by Asana user GID) and, with --live, switches the app to Live data. */
export async function seedRoster(file = path.join(PROJECT_ROOT, 'deploy/roster.json')) {
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  let n = 0;
  for (const team of ['marketing', 'technical', 'data']) {
    for (const [name, gid] of (doc[team] as [string, string][] | undefined) ?? []) {
      await q(`insert into people (display_name, team_slug, asana_user_gid, active) values ($1, $2, $3, true)
        on conflict (asana_user_gid) do update set display_name = excluded.display_name, team_slug = excluded.team_slug, active = true`, [name, team, gid]);
      n++;
    }
  }
  // project manager / team leads who log no task time: on the roster (for their account) but in no team
  for (const [name, gid] of (doc.managers as [string, string][] | undefined) ?? []) {
    await q(`insert into people (display_name, team_slug, asana_user_gid, active) values ($1, null, $2, true)
      on conflict (asana_user_gid) do update set display_name = excluded.display_name, team_slug = null, active = true`, [name, gid]);
    n++;
  }
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]).includes('seed-roster')) {
  await migrate(false);
  const n = await seedRoster();
  if (process.argv.includes('--live')) await setSetting('dataMode', 'live');
  console.log(`roster: ${n} people${process.argv.includes('--live') ? ', data mode: live' : ''}`);
  await closePool();
}
