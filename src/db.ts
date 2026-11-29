import pg from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from './config.js';

pg.types.setTypeParser(1082, (v) => v); // keep DATE as 'YYYY-MM-DD'
pg.types.setTypeParser(20, (v) => Number(v)); // bigint -> number (ids/counts fit)

let pool: pg.Pool | null = null;
export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ connectionString: config.databaseUrl, max: config.dbPoolMax, ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined });
    pool.on('error', (e) => console.error('[db] idle client error', e.message));
    const schema = config.dbSchema;
    if (schema) {
      // Runs before any other query on each new connection (pg queues client queries in order).
      pool.on('connect', (c) => { c.query(`create schema if not exists ${schema}; set search_path to ${schema}, public`).catch((e: Error) => console.error('[db] schema setup failed', e.message)); });
    }
  }
  return pool;
}

export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await getPool().query(sql, params);
  return r.rows as T[];
}
export async function q1<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, params))[0] ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await getPool().connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

export async function closePool() { if (pool) { await pool.end(); pool = null; } }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), fileURLToPath(import.meta.url).includes(`${path.sep}dist${path.sep}`) ? '../..' : '..');
export const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
export const PROJECT_ROOT = ROOT;

export async function migrate(log = true): Promise<string[]> {
  const applied: string[] = [];
  await tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(4242001)');
    await c.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await c.query('select name from schema_migrations')).rows.map((r: { name: string }) => r.name));
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query(readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
      await c.query('insert into schema_migrations (name) values ($1)', [f]);
      applied.push(f);
      if (log) console.log(`[migrate] applied ${f}`);
    }
  });
  return applied;
}

/** Notify every web process (SSE hub) that saved data changed. Payload carries no data, only a hint. */
export async function notifyChange(kind: string, extra: Record<string, unknown> = {}, client?: pg.PoolClient) {
  const payload = JSON.stringify({ kind, ts: Date.now(), ...extra });
  await (client ?? getPool()).query('select pg_notify($1, $2)', ['digitell_changes', payload]);
}
