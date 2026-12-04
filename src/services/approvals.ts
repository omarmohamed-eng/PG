import { q, q1, notifyChange } from '../db.js';
import type { DataSource } from './settings.js';

/** The latest decision on a time entry, when it still applies. */
/** `skipped`: a lead dismissed the flags without anything being fixed; the time is left exactly as it was. */
/** `adjusted`: a lead counts `minutes` for the entry instead of the time typed in Asana (which is kept as it is). */
export interface Approval { decision: 'approved' | 'rejected' | 'skipped' | 'adjusted'; by: string; at: string; note: string | null; minutes?: number }
export type Decision = 'approved' | 'rejected' | 'skipped' | 'adjusted' | 'reset';
/** The longest time a lead may count for one entry. */
export const MAX_ADJUSTED_MINUTES = 24 * 60;

interface Row { record_key: string; decision: Decision; minutes: number | null; raw_total: string | null; adjusted_minutes: number | null; decided_by_name: string; note: string | null; decided_at: Date }

/** The newest decision per entry for the given tasks (all history is kept in the table; "reset" undoes one). */
export async function latestDecisions(source: DataSource, taskGids: string[]): Promise<Map<string, Row>> {
  if (!taskGids.length) return new Map();
  const rows = await q<Row>(`select distinct on (record_key) record_key, decision, minutes, raw_total, adjusted_minutes, decided_by_name, note, decided_at
    from approvals where source = $1 and task_gid = any($2) order by record_key, id desc`, [source, taskGids]);
  return new Map(rows.map((r) => [r.record_key, r]));
}

/**
 * A decision was taken on a particular time as typed. If the time in Asana has changed since (other minutes or another
 * raw value), the decision no longer applies and the entry is pending again.
 */
export function applicable(d: Row | undefined, minutes: number | null, rawTotal: string | null): Approval | null {
  if (!d || d.decision === 'reset') return null;
  if (d.minutes !== minutes || (d.raw_total ?? null) !== (rawTotal ?? null)) return null;
  if (d.decision === 'adjusted' && !(d.adjusted_minutes !== null && d.adjusted_minutes > 0)) return null;
  return { decision: d.decision, by: d.decided_by_name, at: d.decided_at.toISOString(), note: d.note, ...(d.decision === 'adjusted' ? { minutes: d.adjusted_minutes as number } : {}) };
}

/** The entry a decision is about, with the team whose lead decides: the owner's team, else the project's. */
export async function recordForDecision(source: DataSource, recordKey: string) {
  // (a decision is always about the time as typed in Asana, also when an earlier adjustment is what is shown now)
  return q1<{ task_gid: string; duration_minutes: number | null; raw_total: string | null; parse_status: string | null; team: string | null; effective_projects: string[] }>(
    `select r.task_gid, coalesce((r.details->>'originalMinutes')::int, r.duration_minutes) as duration_minutes, r.raw_total, t.effective_projects, r.parse_status,
       coalesce((select p.team_slug from people p where p.asana_user_gid = t.assignee_gid), (select pr.team_slug from projects pr where pr.gid = r.project_gid)) as team
     from time_records r join asana_tasks t on t.source = r.source and t.gid = r.task_gid where r.source = $1 and r.record_key = $2 and r.kind = 'asana_custom'`, [source, recordKey]);
}

export async function recordDecision(source: DataSource, recordKey: string, rec: { task_gid: string; duration_minutes: number | null; raw_total: string | null }, decision: Decision, user: { id: number; name: string }, note: string | null, adjustedMinutes: number | null = null) {
  await q(`insert into approvals (source, record_key, task_gid, decision, minutes, raw_total, decided_by, decided_by_name, note, adjusted_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [source, recordKey, rec.task_gid, decision, rec.duration_minutes, rec.raw_total, user.id, user.name, note && note.trim() ? note.trim().slice(0, 500) : null, decision === 'adjusted' ? adjustedMinutes : null]);
  // the record is rebuilt so a rejection takes the time out (and an undo puts it back) at once
  const { reprocess } = await import('../asana/sync.js');
  await reprocess(source, [rec.task_gid]);
  await notifyChange('approval', { source, task: rec.task_gid });
}

/**
 * An entry as its owner logged it: the time typed in Asana and its own Start→End, with no trace of a lead's
 * adjustment. This is what a person sees on their own page; what is counted is for those who may see the team.
 */
export function asLogged<T extends { duration_minutes: number | null; end_at: Date | null; details: Record<string, unknown> | null }>(row: T): T {
  const d = row.details;
  if (!d || typeof d.originalMinutes !== 'number') return row;
  const { originalMinutes, originalEndAt, originalIntervals, approval, ...rest } = d as Record<string, unknown> & { originalMinutes: number; originalEndAt?: number | null; originalIntervals?: unknown; approval?: unknown };
  void approval;
  return { ...row, duration_minutes: originalMinutes, end_at: typeof originalEndAt === 'number' ? new Date(originalEndAt) : row.end_at, details: { ...rest, ...(originalIntervals ? { intervals: originalIntervals } : {}) } };
}
