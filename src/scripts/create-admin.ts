import { closePool, migrate } from '../db.js';
import { config } from '../config.js';
import { createInvite, upsertUser } from '../services/auth.js';

// Usage: npm run create-admin -- admin@example.com "Admin Name"
// Prints a single-use set-password link to this terminal only. No password is ever passed on the command line.
const [email, ...nameParts] = process.argv.slice(2);
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) { console.error('usage: create-admin <email> [name]'); process.exit(1); }
await migrate(false);
const id = await upsertUser(email, nameParts.join(' ') || email, { isAdmin: true });
const token = await createInvite(id, null, 24);
console.log(`Admin user ${email} (id ${id}). Open this single-use link within 24h to set the password:\n${config.publicUrl}/invite/${token}`);
await closePool();
