import { randomUUID } from 'node:crypto';
import { q, q1, tx, notifyChange } from '../db.js';
import type { DataSource } from './settings.js';

export interface TimerState { id: string; person_id: number; task_gid: string | null; task_name: string | null; state: 'running' | 'paused' | 'stopped'; note: string | null; open_since: Date | null; closed_ms: number }

export async function activeTimer(source: DataSource, personId: number): Promise<TimerState | null> {
  return q1<TimerState>(`select t.id, t.person_id, t.task_gid, t.task_name, t.state, t.note,
      (select started_at from work_sessions s where s.timer_id = t.id and s.ended_at is null) as open_since,
      coalesce((select sum(extract(epoch from (ended_at - started_at)) * 1000) from work_sessions s where s.timer_id = t.id and s.ended_at is not null), 0)::float8 as closed_ms
    from timers t where t.source = $1 and t.person_id = $2 and t.state <> 'stopped'`, [source, personId]);
}

export class SessionError extends Error {}

async function taskName(source: DataSource, gid: string | null): Promise<string | null> {
  if (!gid) return null;
  return (await q1<{ name: string }>('select name from asana_tasks where source = $1 and gid = $2', [source, gid]))?.name ?? null;
}

/** Persistent timer: state lives in the database, so it survives reloads, other devices and restarts. */
export async function timerAction(source: DataSource, personId: number, userId: number, action: 'start' | 'pause' | 'resume' | 'stop', taskGid: string | null, note: string | null) {
  await tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(4243, $1)', [personId]);
    const cur = (await c.query<{ id: string; state: string }>(`select id, state from timers where source = $1 and person_id = $2 and state <> 'stopped'`, [source, personId])).rows[0];
    const now = new Date();
    if (action === 'start') {
      if (cur) throw new SessionError('a timer is already active; stop it first');
      const id = randomUUID();
      const name = await taskName(source, taskGid);
      await c.query(`insert into timers (id, source, person_id, task_gid, task_name, state, note, created_by) values ($1,$2,$3,$4,$5,'running',$6,$7)`, [id, source, personId, taskGid, name, note, userId]);
      await c.query(`insert into work_sessions (source, timer_id, person_id, task_gid, task_name, kind, started_at, note, created_by) values ($1,$2,$3,$4,$5,'timer',$6,$7,$8)`, [source, id, personId, taskGid, name, now, note, userId]);
    } else {
      if (!cur) throw new SessionError('no active timer');
      if (action === 'pause' || action === 'stop') {
        await c.query(`update work_sessions set ended_at = greatest($2, started_at + interval '1 second') where timer_id = $1 and ended_at is null`, [cur.id, now]);
        await c.query('update timers set state = $2, updated_at = now() where id = $1', [cur.id, action === 'pause' ? 'paused' : 'stopped']);
      } else if (action === 'resume') {
        if (cur.state !== 'paused') throw new SessionError('timer is not paused');
        const t = (await c.query<{ task_gid: string | null; task_name: string | null; note: string | null }>('select task_gid, task_name, note from timers where id = $1', [cur.id])).rows[0];
        await c.query(`insert into work_sessions (source, timer_id, person_id, task_gid, task_name, kind, started_at, note, created_by) values ($1,$2,$3,$4,$5,'timer',$6,$7,$8)`, [source, cur.id, personId, t?.task_gid ?? null, t?.task_name ?? null, now, t?.note ?? null, userId]);
        await c.query(`update timers set state = 'running', updated_at = now() where id = $1`, [cur.id]);
      }
    }
    await notifyChange('session', { personId }, c);
  });
}

export async function addManualSession(source: DataSource, personId: number, userId: number, taskGid: string | null, start: Date, end: Date, note: string | null) {
  if (!(end.getTime() > start.getTime())) throw new SessionError('end must be after start');
  if (end.getTime() - start.getTime() > 16 * 3600000) throw new SessionError('a session cannot exceed 16 hours');
  if (end.getTime() > Date.now() + 60000) throw new SessionError('sessions cannot be in the future');
  const name = await taskName(source, taskGid);
  const r = await q1<{ id: number }>(`insert into work_sessions (source, person_id, task_gid, task_name, kind, started_at, ended_at, note, created_by) values ($1,$2,$3,$4,'manual',$5,$6,$7,$8) returning id`,
    [source, personId, taskGid, name, start, end, note, userId]);
  await notifyChange('session', { personId });
  return r?.id;
}

export async function deleteSession(source: DataSource, id: number) {
  await q('delete from work_sessions where source = $1 and id = $2 and kind = \'manual\'', [source, id]);
  await notifyChange('session', {});
}

/** Idle can only be recorded by a team editor/admin (the trustworthy source); enforced by the route. */
export async function addIdle(source: DataSource, personId: number, userId: number, start: Date, end: Date, reason: string) {
  if (!(end.getTime() > start.getTime())) throw new SessionError('end must be after start');
  if (!reason.trim()) throw new SessionError('a reason is required');
  await q('insert into idle_records (source, person_id, started_at, ended_at, reason, recorded_by) values ($1,$2,$3,$4,$5,$6)', [source, personId, start, end, reason.trim(), userId]);
  await notifyChange('idle', { personId });
}
