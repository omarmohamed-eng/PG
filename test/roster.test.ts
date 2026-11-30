import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, q } from '../src/db.js';
import { seedRoster } from '../src/scripts/seed-roster.js';
import { getAccessToken } from '../src/asana/oauth.js';
import { resetDb } from './helpers/db.js';

beforeAll(async () => { await resetDb(); await q('delete from people'); });
afterAll(async () => { await closePool(); });

describe('real roster seed', () => {
  it('upserts the 15 people idempotently: 13 in the three teams, the project manager and the Data lead in none', async () => {
    expect(await seedRoster()).toBe(15);
    expect(await seedRoster()).toBe(15);
    const rows = await q<{ team_slug: string | null; n: number }>('select team_slug, count(*)::int n from people group by team_slug order by team_slug nulls last');
    expect(rows).toEqual([{ team_slug: 'data', n: 3 }, { team_slug: 'marketing', n: 5 }, { team_slug: 'technical', n: 5 }, { team_slug: null, n: 2 }]);
    expect((await q<{ display_name: string }>('select display_name from people where team_slug is null order by 1')).map((x) => x.display_name)).toEqual(['Omar Mohamed', 'Samaa Ahmed']);
    expect((await q('select 1 from people where asana_user_gid = $1', ['1218730817522838'])).length).toBe(1); // Assem Ayman
  });
  it('falls back to a server-side service token when OAuth is not connected', async () => {
    delete process.env.ASANA_ACCESS_TOKEN;
    expect(await getAccessToken()).toBeNull();
    process.env.ASANA_ACCESS_TOKEN = 'test-token-not-real';
    expect(await getAccessToken()).toBe('test-token-not-real');
    delete process.env.ASANA_ACCESS_TOKEN;
  });
});
