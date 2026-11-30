import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, q } from '../src/db.js';
import { seedRoster } from '../src/scripts/seed-roster.js';
import { getAccessToken } from '../src/asana/oauth.js';
import { resetDb } from './helpers/db.js';

beforeAll(async () => { await resetDb(); await q('delete from people'); });
afterAll(async () => { await closePool(); });

describe('real roster seed', () => {
  it('upserts 15 people into the three teams, idempotently', async () => {
    expect(await seedRoster()).toBe(15);
    expect(await seedRoster()).toBe(15);
    const rows = await q<{ team_slug: string; n: number }>('select team_slug, count(*)::int n from people group by team_slug order by team_slug');
    expect(rows).toEqual([{ team_slug: 'data', n: 4 }, { team_slug: 'marketing', n: 6 }, { team_slug: 'technical', n: 5 }]);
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
