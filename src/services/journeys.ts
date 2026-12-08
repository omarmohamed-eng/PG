import { q, tx, notifyChange } from '../db.js';
import type { Schedule } from '../lib/schedule.js';
import { isWorkday } from '../lib/schedule.js';
import { addDays, weekStart } from '../lib/time.js';
import type { AppSettings } from './settings.js';

/** Yammak journey drafts are local only. Asana writes stay disabled; nothing here calls Asana. */
export const JOURNEY_STEPS = [
  { step: 'Content', sort: 1, minutes: 30, ownerKey: 'content', defaultName: 'Zeinab Aziz' },
  { step: 'Flow Chart', sort: 2, minutes: 30, ownerKey: 'flow', defaultName: 'Zeinab Aziz' },
  { step: 'Design', sort: 3, minutes: 60, ownerKey: 'design', defaultName: null },
  { step: 'Execute', sort: 4, minutes: 60, ownerKey: 'execute', defaultName: 'Eslam Osama' },
] as const;

export const draftTitle = (journey: string, step: string) => `${journey} – ${step} (last version)`;

async function ownerFor(key: keyof AppSettings['journeyOwners'], defaultName: string | null, owners: AppSettings['journeyOwners']) {
  const id = owners[key];
  if (id) {
    const r = await q<{ id: number; display_name: string }>('select id, display_name from people where id = $1', [id]);
    if (r[0]) return { id: r[0].id, label: r[0].display_name };
  }
  if (defaultName) {
    const r = await q<{ id: number; display_name: string }>('select id, display_name from people where lower(display_name) = lower($1) and active order by id limit 1', [defaultName]);
    if (r[0]) return { id: r[0].id, label: r[0].display_name };
    return { id: null, label: defaultName };
  }
  return { id: null, label: 'Unassigned (set Design owner in Settings)' };
}

/**
 * One journey per working day (Sunday–Thursday by default), incomplete English journeys first,
 * then by priority. Unique constraints on (journey, step) and (date, step) make this idempotent.
 */
export async function generateWeekDrafts(anyDateInWeek: string, schedule: Schedule, owners: AppSettings['journeyOwners']) {
  const start = weekStart(anyDateInWeek);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => isWorkday(d, schedule));
  const created: { date: string; journey: string }[] = [];
  const resolved = await Promise.all(JOURNEY_STEPS.map((s) => ownerFor(s.ownerKey, s.defaultName, owners)));
  await tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(4244)');
    for (const day of days) {
      const has = await c.query('select 1 from journey_drafts where work_date = $1 limit 1', [day]);
      if (has.rowCount) continue;
      const next = (await c.query<{ id: number; name: string }>(`select j.id, j.name from journeys j where not j.completed and not exists (select 1 from journey_drafts d where d.journey_id = j.id)
        order by (j.language = 'en') desc, j.priority asc, j.id asc limit 1`)).rows[0];
      if (!next) break;
      for (const [i, s] of JOURNEY_STEPS.entries()) {
        const o = resolved[i] as { id: number | null; label: string };
        await c.query(`insert into journey_drafts (journey_id, work_date, step, sort, owner_person_id, owner_label, minutes, title) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`,
          [next.id, day, s.step, s.sort, o.id, o.label, s.minutes, draftTitle(next.name, s.step)]);
      }
      created.push({ date: day, journey: next.name });
    }
    await notifyChange('journeys', {}, c);
  });
  return created;
}

export async function weekDrafts(anyDateInWeek: string) {
  const start = weekStart(anyDateInWeek);
  return q<{ id: number; work_date: string; step: string; sort: number; owner_label: string | null; minutes: number; title: string; journey: string; language: string }>(
    `select d.id, d.work_date, d.step, d.sort, d.owner_label, d.minutes, d.title, j.name as journey, j.language from journey_drafts d join journeys j on j.id = d.journey_id
     where d.work_date between $1 and $2 order by d.work_date, d.sort`, [start, addDays(start, 6)]);
}
