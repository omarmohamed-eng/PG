import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, q } from '../src/db.js';
import { ensureBootstrapAdmin, inviteUser } from '../src/services/auth.js';
import { hashPassword } from '../src/lib/crypto.js';
import { resetDb } from './helpers/db.js';

beforeAll(async () => { await resetDb(); });
afterAll(async () => { await closePool(); });

describe('first-admin bootstrap (hosts without a shell)', () => {
  it('does nothing without BOOTSTRAP_ADMIN_EMAIL', async () => {
    expect(await ensureBootstrapAdmin(undefined)).toBeNull();
    expect(await q('select 1 from users')).toHaveLength(0);
  });
  it('creates an admin with a single-use invite while no admin has a password', async () => {
    const t1 = await ensureBootstrapAdmin('Owner@Digi-Tell.co');
    expect(t1).toMatch(/^[\w-]{20,}$/);
    const t2 = await ensureBootstrapAdmin('owner@digi-tell.co'); // restart: keeps the pending link valid
    expect(t2).toBeNull();
    expect((await inviteUser(t1 as string))?.email).toBe('owner@digi-tell.co');
    const users = await q<{ email: string; is_admin: boolean }>('select email, is_admin from users');
    expect(users).toEqual([{ email: 'owner@digi-tell.co', is_admin: true }]);
    expect((await q('select 1 from invites where used_at is null')).length).toBe(1);
  });
  it('stops once an admin has set a password', async () => {
    await q('update users set password_hash = $1', [await hashPassword('a long enough password')]);
    expect(await ensureBootstrapAdmin('owner@digi-tell.co')).toBeNull();
    expect(await ensureBootstrapAdmin('someone.else@digi-tell.co')).toBeNull();
  });
  it('rejects an invalid email', async () => {
    await q('delete from invites; delete from users');
    expect(await ensureBootstrapAdmin('not-an-email')).toBeNull();
  });
});
