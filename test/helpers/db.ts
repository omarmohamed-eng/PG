import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getPool, migrate, q } from '../../src/db.js';
import { DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT } from '../../src/asana/defaults.js';

/** Fresh schema + config + a private, editable copy of the Asana fixtures. */
export async function resetDb(): Promise<string> {
  const dir = mkdtempSync(path.join(tmpdir(), 'digitell-fx-'));
  cpSync(new URL('../../fixtures/asana', import.meta.url), dir, { recursive: true });
  process.env.ASANA_FIXTURES_DIR = dir;
  await getPool().query('drop schema public cascade; create schema public;');
  await migrate(false);
  for (const p of [...DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT]) {
    await q('insert into projects (gid, name, enabled, team_slug, priority, field_map, requirements, options, kind) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (gid) do update set kind = excluded.kind',
      [p.gid, p.name, p.enabled, p.teamSlug, p.priority, JSON.stringify(p.fieldMap), JSON.stringify(p.requirements), JSON.stringify(p.options), p.kind ?? 'brand']);
  }
  const roster: [string, string, string][] = [['Raha', 'data', '1209100000000001'], ['Omar', 'data', '1209100000000002'], ['Mona', 'data', '1209100000000003'],
    ['Zeinab', 'marketing', '1209100000000004'], ['Nour', 'marketing', '1209100000000006'], ['Islam', 'technical', '1209100000000005'], ['Ahmed', 'technical', '1209100000000007']];
  for (const [n, t, g] of roster) await q('insert into people (display_name, team_slug, asana_user_gid) values ($1,$2,$3)', [n, t, g]);
  return dir;
}

export const personId = async (name: string) => (await q<{ id: number }>('select id from people where display_name = $1', [name]))[0]?.id as number;
