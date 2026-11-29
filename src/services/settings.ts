import { q, q1 } from '../db.js';
import { DEFAULT_SCHEDULE, type Schedule } from '../lib/schedule.js';

export type DataSource = 'demo' | 'live';

export interface AppSettings {
  schedule: Schedule;
  dataMode: DataSource;
  asanaWritesEnabled: boolean;
  assistantEnabled: boolean;
  journeyOwners: { content: number | null; flow: number | null; design: number | null; execute: number | null };
  discrepancyWarnMinutes: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  schedule: DEFAULT_SCHEDULE,
  dataMode: 'demo',
  asanaWritesEnabled: false,
  assistantEnabled: false,
  journeyOwners: { content: null, flow: null, design: null, execute: null },
  discrepancyWarnMinutes: 15,
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await q<{ key: string; value: unknown }>('select key, value from settings');
  const s = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
  for (const r of rows) if (r.key in s) s[r.key] = r.value;
  const out = s as unknown as AppSettings;
  out.schedule = { ...DEFAULT_SCHEDULE, ...out.schedule };
  // Hard safety: Asana writes and the assistant stay off unless an admin turns them on.
  out.asanaWritesEnabled = out.asanaWritesEnabled === true;
  out.assistantEnabled = out.assistantEnabled === true;
  return out;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  await q('insert into settings (key, value, updated_at) values ($1, $2, now()) on conflict (key) do update set value = excluded.value, updated_at = now()', [key, JSON.stringify(value)]);
}

export async function getSyncState<T = Record<string, unknown>>(key: string): Promise<T | null> {
  const r = await q1<{ value: T }>('select value from sync_state where key = $1', [key]);
  return r?.value ?? null;
}
export async function setSyncState(key: string, value: unknown) {
  await q('insert into sync_state (key, value, updated_at) values ($1, $2, now()) on conflict (key) do update set value = excluded.value, updated_at = now()', [key, JSON.stringify(value)]);
}
