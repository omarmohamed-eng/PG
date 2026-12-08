import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { closePool, q } from '../src/db.js';
import { seedRoster } from '../src/scripts/seed-roster.js';
import { getAccessToken } from '../src/asana/oauth.js';
import { resetDb } from './helpers/db.js';

beforeAll(async () => { await resetDb(); await q('delete from people'); });
afterAll(async () => { await closePool(); });

describe('real roster seed', () => {
  it('upserts the 14 people idempotently: 13 in the three teams, the project manager in none', async () => {
    expect(await seedRoster()).toBe(14);
    expect(await seedRoster()).toBe(14);
    const rows = await q<{ team_slug: string | null; n: number }>('select team_slug, count(*)::int n from people group by team_slug order by team_slug nulls last');
    expect(rows).toEqual([{ team_slug: 'data', n: 4 }, { team_slug: 'marketing', n: 4 }, { team_slug: 'technical', n: 5 }, { team_slug: null, n: 1 }]);
    expect((await q<{ display_name: string }>('select display_name from people where team_slug is null order by 1')).map((x) => x.display_name)).toEqual(['Samaa Ahmed']);
    expect((await q('select 1 from people where asana_user_gid = $1', ['1218730817522838'])).length).toBe(1); // Assem Ayman
  });
  it('a fresh install gets who decides and who sees every team, and the company\'s timezone — once; later changes made in Settings are kept', async () => {
    const flags = async () => (await q<{ display_name: string; approves_teams: string[]; sees_all: boolean }>("select display_name, approves_teams, sees_all from people where approves_teams <> '{}' or sees_all order by display_name"))
      .map((x) => [x.display_name, [...x.approves_teams].sort().join(','), x.sees_all]);
    expect(await flags()).toEqual([['Eslam Embaby', 'technical', true], ['Omar Mohamed', 'data,marketing,technical', true], ['Samaa Ahmed', 'data,marketing,technical', true]]);
    expect((await q<{ value: { timezone: string; workdays: number[] } }>("select value from settings where key = 'schedule'"))[0]?.value).toMatchObject({ timezone: 'Africa/Cairo', workdays: [0, 1, 2, 3, 4, 5, 6] }); // the company works every day
    // an admin changes both in Settings; seeding again (re-running the installer) leaves them alone
    await q("update people set approves_teams = '{data}', sees_all = false where display_name = 'Omar Mohamed'");
    await q(`update settings set value = jsonb_set(value, '{timezone}', '"Asia/Riyadh"') where key = 'schedule'`);
    await seedRoster();
    expect((await flags()).find((x) => x[0] === 'Omar Mohamed')).toEqual(['Omar Mohamed', 'data', false]);
    expect((await q<{ value: { timezone: string } }>("select value from settings where key = 'schedule'"))[0]?.value.timezone).toBe('Asia/Riyadh');
  });
  it('someone who left is off the roster and cannot sign in; their namesake in another team is untouched', async () => {
    await q("insert into people (display_name, team_slug, asana_user_gid) values ('Eslam Osama', 'marketing', '1221008830478917')");
    const left = (await q<{ id: number }>("select id from people where display_name = 'Eslam Osama'"))[0]?.id as number;
    const uid = (await q<{ id: number }>("insert into users (email, name, person_id) values ('left@t.test', 'Eslam Osama', $1) returning id", [left]))[0]?.id as number;
    await q("insert into sessions (token_hash, user_id, expires_at) values ('h-left', $1, now() + interval '1 day')", [uid]);
    await q(readFileSync(new URL('../migrations/019_eslam_osama_left.sql', import.meta.url), 'utf8'));
    expect(await q('select active from people where id = $1', [left])).toEqual([{ active: false }]);
    expect(await q('select active from users where id = $1', [uid])).toEqual([{ active: false }]);
    expect(await q("select 1 from sessions where token_hash = 'h-left'")).toEqual([]);
    expect((await q<{ n: number }>("select count(*)::int n from people where active and display_name like 'Eslam%'"))[0]?.n).toBe(1); // Eslam Embaby, technical
    expect(await seedRoster()).toBe(14); // seeding again does not bring him back
    expect(await q('select active from people where id = $1', [left])).toEqual([{ active: false }]);
  });
  it('falls back to a server-side service token when OAuth is not connected', async () => {
    delete process.env.ASANA_ACCESS_TOKEN;
    expect(await getAccessToken()).toBeNull();
    process.env.ASANA_ACCESS_TOKEN = 'test-token-not-real';
    expect(await getAccessToken()).toBe('test-token-not-real');
    delete process.env.ASANA_ACCESS_TOKEN;
  });
});
