import { writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { closePool, q, q1 } from '../db.js';
import { hashPassword } from '../lib/crypto.js';
import { setGrant, upsertUser } from '../services/auth.js';

/**
 * LOCAL/TEST ONLY: creates demo users with random passwords written to a file you choose
 * (never printed). Usage: tsx src/scripts/dev-users.ts <output.json>
 */
const out = process.argv[2];
if (!out) { console.error('usage: dev-users <output.json>'); process.exit(1); }
if (process.env.NODE_ENV === 'production') { console.error('refusing to run in production'); process.exit(1); }
const pid = async (n: string) => (await q1<{ id: number }>('select id from people where display_name = $1', [n]))?.id ?? null;
const users = [
  { key: 'admin', email: 'admin@example.test', name: 'Demo Admin', isAdmin: true, person: null, grants: [] as string[][] },
  { key: 'dataViewer', email: 'viewer.data@example.test', name: 'Data Viewer', isAdmin: false, person: null, grants: [['team', 'data', 'viewer']] },
  { key: 'raha', email: 'raha@example.test', name: 'Raha', isAdmin: false, person: 'Raha', grants: [['team', 'data', 'viewer']] },
  { key: 'mktEditor', email: 'editor.marketing@example.test', name: 'Marketing Editor', isAdmin: false, person: null, grants: [['team', 'marketing', 'editor']] },
  { key: 'yammakOnly', email: 'yammak.viewer@example.test', name: 'Yammak Project Viewer', isAdmin: false, person: null, grants: [['project', '1210182543396088', 'viewer']] },
];
const creds: Record<string, { email: string; password: string }> = {};
for (const u of users) {
  const id = await upsertUser(u.email, u.name, { isAdmin: u.isAdmin, personId: u.person ? await pid(u.person) : null, lang: 'en' });
  const password = randomBytes(18).toString('base64url');
  await q('update users set password_hash = $1, active = true where id = $2', [await hashPassword(password), id]);
  for (const [t, s, r] of u.grants) await setGrant(id, t as "team", s as string, r as "viewer");
  creds[u.key] = { email: u.email, password };
}
writeFileSync(out, JSON.stringify(creds, null, 2), { mode: 0o600 });
console.log(`wrote ${Object.keys(creds).length} test users to ${out}`);
await closePool();
