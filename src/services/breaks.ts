import { q, q1, notifyChange } from '../db.js';
import type { DataSource } from './settings.js';
import { SessionError } from './sessions.js';
import { localDateOf, zonedToUtc } from '../lib/time.js';

/** Longer than this is not a break (a typing slip, or a different kind of absence). */
export const MAX_BREAK_MINUTES = 240;
/** Breaks starting within this many minutes of each other on different days are "the same time of day". */
export const SAME_TIME_MINUTES = 30;

export interface BreakRow { id: number; person_id: number; started_at: Date; ended_at: Date; note: string | null; recorded_by_name: string }

/**
 * A break really taken: recorded by an admin, the team's lead or a team editor (checked by the caller), never assumed.
 * It must end after it starts, be short enough to be a break, and not overlap one already recorded for that person.
 */
export async function addBreak(source: DataSource, personId: number, start: Date, end: Date, by: { id: number; name: string }, note: string | null) {
  const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
  if (!(minutes > 0)) throw new SessionError('the break must end after it starts');
  if (minutes > MAX_BREAK_MINUTES) throw new SessionError(`a break is at most ${MAX_BREAK_MINUTES / 60} hours`);
  if (await q1('select 1 from breaks where source = $1 and person_id = $2 and started_at < $4 and ended_at > $3', [source, personId, start, end])) throw new SessionError('a break is already recorded in that time');
  await q('insert into breaks (source, person_id, started_at, ended_at, note, recorded_by, recorded_by_name) values ($1,$2,$3,$4,$5,$6,$7)',
    [source, personId, start, end, note && note.trim() ? note.trim().slice(0, 200) : null, by.id, by.name]);
  await notifyChange('break', { source, person: personId });
}

export async function breakOwner(source: DataSource, id: number) {
  return q1<{ id: number; person_id: number; team_slug: string | null }>('select b.id, b.person_id, p.team_slug from breaks b join people p on p.id = b.person_id where b.source = $1 and b.id = $2', [source, id]);
}
export async function deleteBreak(source: DataSource, id: number) {
  await q('delete from breaks where source = $1 and id = $2', [source, id]);
  await notifyChange('break', { source });
}

/** Breaks of these people that touch the local days from..to, oldest first. */
export async function listBreaks(source: DataSource, personIds: number[], from: string, to: string, tz: string): Promise<BreakRow[]> {
  if (!personIds.length) return [];
  return q<BreakRow>('select id, person_id, started_at, ended_at, note, recorded_by_name from breaks where source = $1 and person_id = any($2) and started_at < $4 and ended_at > $3 order by started_at',
    [source, personIds, new Date(zonedToUtc(from, 0, tz)), new Date(zonedToUtc(to, 24 * 60, tz))]);
}

export type BreakFlag = 'early' | 'late' | 'over';
/**
 * One person's breaks against the company rule: which started before the earliest time, which ended after the latest
 * return, and which took their day past the daily allowance (that break and any after it that day).
 */
export function judgeBreaks(rows: Pick<BreakRow, 'id' | 'started_at' | 'ended_at'>[], rules: { allowance: number; notBefore: number; backBy: number }, tz: string) {
  const flags = new Map<number, BreakFlag[]>(); const perDay = new Map<string, number>();
  for (const r of [...rows].sort((a, b) => a.started_at.getTime() - b.started_at.getTime())) {
    const day = localDateOf(r.started_at.getTime(), tz); const midnight = zonedToUtc(day, 0, tz);
    const start = (r.started_at.getTime() - midnight) / 60000; const end = (r.ended_at.getTime() - midnight) / 60000;
    const total = (perDay.get(day) ?? 0) + Math.round(end - start); perDay.set(day, total);
    flags.set(r.id, [...(start < rules.notBefore ? ['early' as const] : []), ...(end > rules.backBy ? ['late' as const] : []), ...(total > rules.allowance ? ['over' as const] : [])]);
  }
  const over = [...perDay.values()].filter((m) => m > rules.allowance);
  const count = (f: BreakFlag) => [...flags.values()].filter((x) => x.includes(f)).length;
  return { flags, early: count('early'), late: count('late'), overDays: over.length, overMinutes: over.reduce((a, m) => a + m - rules.allowance, 0), dayTotals: perDay };
}

export interface BreakHabit {
  count: number; minutes: number; days: number; longest: number; average: number;
  /** The time of day most of this person's breaks start around (minutes after midnight, to the quarter hour), and on how many days. */
  usualStart: number | null; usualDays: number;
  /** True when the break comes back around the same time on at least two different days. */
  repeats: boolean;
}

/** How one person takes breaks over a period: how many, how long, and whether they come at the same time of day. */
export function breakHabit(rows: Pick<BreakRow, 'started_at' | 'ended_at'>[], tz: string): BreakHabit {
  const list = rows.map((r) => {
    const day = localDateOf(r.started_at.getTime(), tz);
    return { day, start: Math.round((r.started_at.getTime() - zonedToUtc(day, 0, tz)) / 60000), minutes: Math.round((r.ended_at.getTime() - r.started_at.getTime()) / 60000) };
  });
  const minutes = list.reduce((a, b) => a + b.minutes, 0);
  let best: { days: number; starts: number[] } = { days: 0, starts: [] };
  for (const anchor of [...list].sort((a, b) => a.start - b.start)) {
    const near = list.filter((x) => Math.abs(x.start - anchor.start) <= SAME_TIME_MINUTES);
    const days = new Set(near.map((x) => x.day)).size;
    if (days > best.days) best = { days, starts: near.map((x) => x.start) };
  }
  const usual = best.starts.length ? Math.round(best.starts.reduce((a, b) => a + b, 0) / best.starts.length / 15) * 15 : null;
  return { count: list.length, minutes, days: new Set(list.map((x) => x.day)).size, longest: Math.max(0, ...list.map((x) => x.minutes)), average: list.length ? Math.round(minutes / list.length) : 0,
    usualStart: usual, usualDays: best.days, repeats: best.days >= 2 };
}
