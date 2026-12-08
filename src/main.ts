import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './web/server.js';
import { runWorker } from './worker.js';

/**
 * Single-process mode for hosts that run one Node.js app (e.g. Hostinger Node.js hosting):
 * the web server and the background worker share one process. Migrations are advisory-locked,
 * so starting both is safe. Platforms with separate services (Render) run server.js and worker.js.
 */
export async function startAll() {
  await startServer();
  void runWorker().catch((e) => { console.error('[main] worker stopped', e); process.exit(1); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) void startAll();
