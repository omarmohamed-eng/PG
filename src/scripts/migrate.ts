import { closePool, migrate } from '../db.js';
const applied = await migrate();
console.log(applied.length ? `applied: ${applied.join(', ')}` : 'up to date');
await closePool();
