/**
 * End-to-end check with real processes:
 *  1. two browser sessions; a save in one appears in the other via SSE (< 5 s), no reload
 *  2. running timer ticks every second in the browser
 *  3. all browsers closed -> the worker still syncs fixture edits (periodic fallback)
 *  4. signed webhook -> worker fetches only the affected task; processing time measured
 * Usage: E2E_DATABASE_URL=postgres://... npm run test:e2e
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { hmacSha256Hex } from '../../src/lib/crypto.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright-core');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/digitell_e2e';
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(path.join(tmpdir(), 'digitell-e2e-'));
const fixtures = path.join(tmp, 'fixtures');
cpSync(path.join(ROOT, 'fixtures/asana'), fixtures, { recursive: true });
const env = { ...process.env, DATABASE_URL: DB, ASANA_FIXTURES_DIR: fixtures, PUBLIC_URL: BASE, PORT: String(PORT), SYNC_INTERVAL_SEC: '3', NODE_ENV: 'test' };
const results: Record<string, unknown> = {};
const procs: ChildProcess[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function run(args: string[], name: string, wait = true): Promise<void> | ChildProcess {
  const p = spawn('npx', ['tsx', ...args], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: !wait });
  const out: string[] = [];
  p.stdout?.on('data', (d) => out.push(String(d)));
  p.stderr?.on('data', (d) => out.push(String(d)));
  if (!wait) { procs.push(p); (p as ChildProcess & { out: string[] }).out = out; return p; }
  return new Promise((res, rej) => p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`${name} failed: ${out.join('')}`)))));
}

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms: number, label: string): Promise<{ value: T; ms: number }> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn().catch(() => null);
    if (v) return { value: v as T, ms: Date.now() - t0 };
    await sleep(100);
  }
  throw new Error(`timeout: ${label}`);
}

async function main() {
  console.error('[e2e] start');
  const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await admin.connect();
  const dbName = DB.split('/').pop() as string;
  await admin.query(`drop database if exists ${dbName} with (force)`);
  await admin.query(`create database ${dbName}`);
  await admin.end();
  await run(['src/scripts/seed-demo.ts'], 'seed');
  console.error('[e2e] seeded');
  const credsFile = path.join(tmp, 'creds.json');
  await run(['src/scripts/dev-users.ts', credsFile], 'users');
  const creds = JSON.parse(readFileSync(credsFile, 'utf8')) as Record<string, { email: string; password: string }>;
  run(['src/web/server.ts'], 'web', false);
  const worker = run(['src/worker.ts'], 'worker', false) as ChildProcess & { out: string[] };
  await waitFor(async () => (await fetch(`${BASE}/healthz`)).ok, 20000, 'web up');
  console.error('[e2e] web up');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();

  // ---- 1 + 2: two browser sessions
  const browser = await chromium.launch();
  async function session(who: string) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addCookies([{ name: 'lang', value: 'en', url: BASE }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`);
    await page.fill('input[name=email]', creds[who]?.email as string);
    await page.fill('input[name=password]', creds[who]?.password as string);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('form button')]);
    return page;
  }
  const a = await session('admin');
  const b = await session('mktEditor');
  console.error('[e2e] sessions');
  const zeinab = (await db.query<{ id: number }>("select id from people where display_name = 'Zeinab'")).rows[0]?.id;
  await b.goto(`${BASE}/team/marketing?date=2026-11-26`);
  await b.waitForFunction(() => (window as unknown as { __live: { connected: boolean } }).__live?.connected === true, null, { timeout: 10000 });
  results.connectionStatusShown = await b.textContent('#conn-label');
  const navMarker = await b.evaluate(() => { (window as unknown as { __marker: number }).__marker = 42; return 42; });
  const rowText = () => b.textContent(`tr[data-person="${zeinab}"] td.rec`);
  const before = await rowText();
  console.error('[e2e] before');

  await a.goto(`${BASE}/team/marketing/person/${zeinab}?from=2026-11-26&to=2026-11-26`);
  await a.click('details.card summary');
  await a.fill('form[action="/api/sessions"] input[name=start]', '09:00');
  await a.fill('form[action="/api/sessions"] input[name=end]', '10:45');
  const tSave = Date.now();
  await a.click('form[action="/api/sessions"] button');
  const seen = await waitFor(async () => { const t = await rowText(); return t !== before ? t : null; }, 8000, 'live update in second browser');
  const reloaded = (await b.evaluate(() => (window as unknown as { __marker?: number }).__marker)) !== navMarker;
  const sseLatency = await b.evaluate(() => (window as unknown as { __live: { updates: { ms: number }[] } }).__live.updates.at(-1)?.ms ?? null);
  console.error('[e2e] live seen');
  results.liveUpdate = { before, after: seen.value, clickToVisibleMs: Date.now() - tSave, dbSaveToSwapMs: sseLatency, pageReloaded: reloaded, under5s: Date.now() - tSave < 5000 };

  // Running timer ticks each second (persistent, server-side state)
  await a.goto(`${BASE}/team/marketing/person/${zeinab}?from=2026-11-29&to=2026-11-29`);
  await a.click('form[action="/api/timer"] button[value=start]');
  await a.waitForSelector('#timer-box [data-timer-since]');
  const t1 = await a.textContent('#timer-box [data-timer-since]');
  await sleep(2200);
  const t2 = await a.textContent('#timer-box [data-timer-since]');
  await b.goto(`${BASE}/team/marketing`);
  results.timer = { first: t1, afterTwoSeconds: t2, ticking: t1 !== t2, visibleToOtherSession: (await b.textContent('.running')) ?? null };
  await a.click('form[action="/api/timer"] button[value=stop]');

  // ---- 3: all browsers closed, worker keeps syncing
  await browser.close();
  results.browsersOpenDuringBackgroundSync = 0;
  const file = path.join(fixtures, 'asana.json');
  const edit = (gid: string, value: string) => {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const t = doc.tasks.find((x: { gid: string }) => x.gid === gid);
    t.custom_fields.find((f: { gid: string }) => f.gid === '1220654123082988').text_value = value;
    t.modified_at = new Date(Date.now() + 60000).toISOString();
    // Asana records every field change as a story; time entries are built from that history
    (doc.stories[gid] ??= []).push({ gid: `s-e2e-${gid}-${doc.stories[gid].length}`, resource_type: 'story', resource_subtype: 'text_custom_field_changed', created_at: '2026-11-29T16:30:00.000Z',
      created_by: { gid: '1209100000000001', name: 'Raha' }, custom_field: { gid: '1220654123082988', name: 'total time' }, new_text_value: value });
    writeFileSync(file, JSON.stringify(doc));
  };
  edit('1220774158083277', '1h 45m');
  const bg = await waitFor(async () => {
    const r = await db.query<{ duration_minutes: number }>("select duration_minutes from time_records where source='demo' and task_gid='1220774158083277' and is_current");
    return r.rows[0]?.duration_minutes === 105 ? 105 : null;
  }, 15000, 'background sync');
  results.backgroundSync = { newMinutes: bg.value, msAfterEdit: bg.ms, viaPeriodicFallbackEverySec: 3 };

  // ---- 4: signed webhook -> worker fetches only the affected task
  const hook = (await db.query<{ id: number }>("insert into webhooks (source, resource_gid) values ('demo', '1203264719876738') returning id")).rows[0]?.id;
  const secret = 'e2e-secret-abcdefghijklmnop';
  const hs = await fetch(`${BASE}/api/asana/webhook/${hook}`, { method: 'POST', headers: { 'x-hook-secret': secret } });
  edit('1220718539442545', '2h 30m');
  const body = JSON.stringify({ events: [{ action: 'changed', created_at: new Date().toISOString(), resource: { gid: '1220718539442545', resource_type: 'task' }, change: { field: 'custom_fields' } }] });
  const tPost = Date.now();
  const res = await fetch(`${BASE}/api/asana/webhook/${hook}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hook-signature': hmacSha256Hex(secret, body) }, body });
  const wh = await waitFor(async () => {
    const r = await db.query<{ duration_minutes: number }>("select duration_minutes from time_records where source='demo' and task_gid='1220718539442545' and is_current");
    return r.rows[0]?.duration_minutes === 150 ? 150 : null;
  }, 10000, 'webhook processing');
  const ev = (await db.query<{ delivery_ms: number; processed_at: Date; received_at: Date }>('select delivery_ms, processed_at, received_at from webhook_events order by id desc limit 1')).rows[0];
  results.webhook = {
    handshakeStatus: hs.status, handshakeEchoed: hs.headers.get('x-hook-secret') === secret, eventStatus: res.status, newMinutes: wh.value,
    receiveToRecordUpdatedMs: Date.now() - tPost, deliveryMsRecorded: ev?.delivery_ms, workerProcessingMs: ev ? ev.processed_at.getTime() - ev.received_at.getTime() : null,
    workerLog: worker.out.join('').split('\n').filter((l) => l.includes('webhook batch')).slice(-1)[0]?.replace(/^\S+ /, ''),
  };
  await db.end();
  console.log(JSON.stringify(results, null, 2));
  const ok = (results.liveUpdate as { under5s: boolean; pageReloaded: boolean }).under5s && !(results.liveUpdate as { pageReloaded: boolean }).pageReloaded && (results.timer as { ticking: boolean }).ticking;
  if (!ok) throw new Error('E2E expectations failed');
  console.log('E2E PASSED');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => {
  for (const p of procs) { try { if (p.pid) process.kill(-p.pid, 'SIGTERM'); } catch { /* already gone */ } }
  setTimeout(() => process.exit(), 500);
});
