import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config, assertProductionConfig } from './config.js';
import { migrate, q, q1, getPool, notifyChange } from './db.js';
import { apiFor, syncProjects, syncTasksByGid, verifyProjects, loadProjectConfigs, reprocess } from './asana/sync.js';
import { affectedTaskGids, type WebhookEvent } from './asana/webhook.js';
import { setSyncState, getSyncState, type DataSource } from './services/settings.js';

/**
 * Always-on background worker. Runs independently of any browser:
 *  - processes verified webhook events (fetches only affected tasks), with retries + backoff
 *  - incremental sync every SYNC_INTERVAL_SEC as a fallback, full reconcile every RECONCILE_INTERVAL_SEC
 *  - heartbeat so dashboards can show worker health
 */
const SOURCES: DataSource[] = ['live', 'demo'];
let lastError: string | null = null;
let wake: (() => void) | null = null;
let stopping = false;
const lastRun: Record<string, number> = {};
const failures: Record<string, { n: number; until: number }> = {};

const log = (...a: unknown[]) => console.log(new Date().toISOString(), '[worker]', ...a);

let activity = 'idle';
async function heartbeat() {
  await setSyncState('worker_heartbeat', { at: new Date().toISOString(), pid: process.pid, lastError, activity });
}

async function processWebhookQueue(): Promise<number> {
  const rows = await q<{ id: number; source: DataSource; payload: { events: WebhookEvent[] }; attempts: number }>(`update webhook_events set attempts = attempts + 1, next_attempt_at = now() + interval '5 minutes'
    where id in (select id from webhook_events where processed_at is null and next_attempt_at <= now() and attempts < 8 order by id for update skip locked limit 50)
    returning id, source, payload, attempts`);
  if (!rows.length) return 0;
  for (const source of SOURCES) {
    const batch = rows.filter((r) => r.source === source);
    if (!batch.length) continue;
    const gids = [...new Set(batch.flatMap((r) => affectedTaskGids(r.payload.events ?? [])))];
    try {
      const api = await apiFor(source);
      if (!api) throw new Error(source === 'live' ? 'no Asana OAuth token' : 'ASANA_FIXTURES_DIR not set');
      const n = gids.length ? await syncTasksByGid(api, source, gids) : 0;
      await q('update webhook_events set processed_at = now(), last_error = null where id = any($1)', [batch.map((r) => r.id)]);
      log(`webhook batch (${source}): ${batch.length} deliveries -> ${gids.length} task(s), ${n} touched, ${api.requests} requests`);
    } catch (e) {
      lastError = `webhook: ${(e as Error).message}`;
      for (const r of batch) {
        const backoff = Math.min(3600, 2 ** r.attempts * 5);
        await q(`update webhook_events set last_error = $2, next_attempt_at = now() + ($3 || ' seconds')::interval where id = $1`, [r.id, (e as Error).message.slice(0, 500), String(backoff)]);
      }
      log('webhook batch failed', (e as Error).message);
    }
  }
  return rows.length;
}

async function periodic() {
  for (const source of SOURCES) {
    const api = await apiFor(source).catch(() => null);
    if (!api) continue;
    const now = Date.now();
    const f = failures[source];
    if (f && now < f.until) continue; // backing off after a failure
    // A full pass is due on the reconcile interval, and until one has completed (e.g. after an interrupted first import).
    const coverage = await getSyncState<{ backfillAt?: string; backfillDays?: number }>(`coverage:${source}`);
    const neverCompleted = !coverage?.backfillAt || coverage.backfillDays !== config.syncCompletedSinceDays;
    const fullDue = neverCompleted || !lastRun[`full:${source}`] || now - (lastRun[`full:${source}`] as number) > config.reconcileIntervalSec * 1000;
    const incDue = !lastRun[`inc:${source}`] || now - (lastRun[`inc:${source}`] as number) > config.syncIntervalSec * 1000;
    if (!fullDue && !incDue) continue;
    try {
      activity = `sync ${source} (${fullDue ? 'full' : 'incremental'})`;
      const r = await syncProjects(api, source, fullDue ? 'full' : 'incremental');
      if (r.skipped) { log(`sync (${source}) skipped: another sync is running`); continue; }
      lastRun[`inc:${source}`] = Date.now();
      if (fullDue) lastRun[`full:${source}`] = Date.now();
      lastError = null;
      delete failures[source];
      log(`${r.mode} sync (${source}): ${r.tasks} tasks, ${r.unchangedSkipped ?? 0} unchanged, ${r.detailFetches ?? 0} detail fetches, ${r.requests} requests, ${r.rateLimited} rate-limited, ${r.ms} ms${r.notes.length ? ` notes: ${r.notes.slice(0, 3).join('; ')}` : ''}`);
    } catch (e) {
      lastError = `sync ${source}: ${(e as Error).message}`.slice(0, 500);
      const n = (failures[source]?.n ?? 0) + 1;
      const wait = Math.min(30 * 60_000, 30_000 * 2 ** (n - 1)); // 30 s, 1 m, 2 m … up to 30 min
      failures[source] = { n, until: Date.now() + wait };
      log(`sync failed (attempt ${n}, next try in ${Math.round(wait / 1000)} s)`, lastError);
    }
  }
}

async function registerWebhooks(source: DataSource) {
  const api = await apiFor(source);
  if (!api) throw new Error('Asana is not connected');
  if (!config.publicUrl.startsWith('https://') && source === 'live') throw new Error('PUBLIC_URL must be the stable HTTPS URL before registering webhooks');
  for (const p of (await loadProjectConfigs()).values()) {
    if (!p.enabled) continue;
    await q('delete from webhooks where source = $1 and resource_gid = $2 and asana_webhook_gid is null and secret_enc is null', [source, p.gid]); // leftovers of failed attempts
    const existing = await q1('select id from webhooks where source = $1 and resource_gid = $2 and secret_enc is not null', [source, p.gid]);
    if (existing) continue;
    const row = await q1<{ id: number }>('insert into webhooks (source, resource_gid) values ($1, $2) returning id', [source, p.gid]);
    const target = `${config.publicUrl}/api/asana/webhook/${row?.id}`;
    // Asana performs the X-Hook-Secret handshake against `target` before this call returns.
    try {
      const hook = await api.createWebhook(p.gid, target);
      await q('update webhooks set asana_webhook_gid = $2 where id = $1', [row?.id, hook.gid]);
    } catch (e) {
      await q('delete from webhooks where id = $1 and asana_webhook_gid is null', [row?.id]);
      throw e;
    }
    log(`registered webhook for ${p.name} -> ${target}`);
  }
}

async function handleRequests() {
  for (const source of SOURCES) {
    const req = await getSyncState<{ action: string; at: string; done?: boolean }>(`request:${source}`);
    if (!req || req.done) continue;
    await setSyncState(`request:${source}`, { ...req, done: true, startedAt: new Date().toISOString() });
    try {
      const api = await apiFor(source);
      if (!api) throw new Error(source === 'live' ? 'Asana is not connected (OAuth pending)' : 'ASANA_FIXTURES_DIR not set');
      activity = `${req.action} ${source} (requested from Settings)`;
      if (req.action === 'sync') { const r = await syncProjects(api, source, 'full'); log('manual sync', r.tasks, 'tasks'); }
      if (req.action === 'verify') log('verify', JSON.stringify(await verifyProjects(api)).slice(0, 300));
      if (req.action === 'webhooks') await registerWebhooks(source);
      lastError = null;
    } catch (e) {
      lastError = `${req.action} ${source}: ${(e as Error).message}`;
      log('request failed', lastError);
    }
  }
}

async function listen() {
  const c = new pg.Client({ connectionString: config.databaseUrl, ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined });
  c.on('error', (e) => { log('listen error', e.message); setTimeout(() => void listen().catch(() => undefined), 3000); });
  await c.connect();
  await c.query('listen digitell_worker');
  c.on('notification', () => wake?.());
}

export async function runWorker() {
  assertProductionConfig();
  await migrate(false);
  await listen();
  log(`started; sync every ${config.syncIntervalSec}s, reconcile every ${config.reconcileIntervalSec}s, fixtures=${config.asanaFixturesDir || 'off'}`);
  // The heartbeat runs on its own timer so a long import never looks like a dead worker.
  await heartbeat().catch(() => undefined);
  setInterval(() => void heartbeat().catch(() => undefined), 10000).unref();
  // Tasks stored by an earlier version (or before a timezone/mapping change) get their records rebuilt
  // from the stored Asana data right away: local work only, no Asana requests, idempotent.
  for (const source of SOURCES) {
    try {
      activity = `reprocess ${source}`;
      const t0 = Date.now();
      const r = await reprocess(source, null);
      if (r.tasks) { log(`startup reprocess (${source}): ${r.tasks} tasks -> ${r.records} records in ${Date.now() - t0} ms`); await notifyChange('reprocess', { source }); }
    } catch (e) { log('startup reprocess failed', (e as Error).message); }
  }
  while (!stopping) {
    try {
      activity = 'idle';
      await handleRequests();
      while (await processWebhookQueue()) { /* drain */ }
      await periodic();
    } catch (e) {
      lastError = (e as Error).message;
      log('loop error', lastError);
    }
    await new Promise<void>((r) => { const t = setTimeout(r, 2000); wake = () => { clearTimeout(t); r(); }; });
  }
}

process.on('SIGTERM', () => { stopping = true; void getPool().end().finally(() => process.exit(0)); });
process.on('SIGINT', () => { stopping = true; void getPool().end().finally(() => process.exit(0)); });

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) void runWorker();
