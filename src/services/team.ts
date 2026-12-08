import { q } from '../db.js';
import { asLogged } from './approvals.js';
import { listBreaks } from './breaks.js';
import { computePersonDay, type DayRecord, type DaySession, type DayIdle, type PersonDayMetrics } from '../lib/metrics.js';
import type { Schedule } from '../lib/schedule.js';
import { addDays, daysBetween, zonedToUtc, localDateOf } from '../lib/time.js';
import { parseEstimate, estimateVerdict } from '../lib/duration.js';
import { parseFieldClock, rawFieldValue, type AsanaCustomField } from '../asana/normalize.js';
import { canViewTeam, readableProjects, seesDecisions, type Principal } from './auth.js';
import { sumMetrics } from '../lib/metrics.js';
import type { DataSource } from './settings.js';

export interface Person { id: number; display_name: string; team_slug: string | null; asana_user_gid: string | null; email: string | null; active: boolean; shift: Partial<Schedule> | null; /** teams this person leads: they approve or reject those teams' flagged time */ approves_teams: string[]; /** may see every team (without being an admin) */ sees_all: boolean }

export async function listPeople(team?: string, includeInactive = false): Promise<Person[]> {
  return q<Person>(`select id, display_name, team_slug, asana_user_gid, email, active, shift, approves_teams, sees_all from people where ($1::text is null or team_slug = $1) and ($2 or active)
    -- the team's lead comes first in their own team, then everyone by name
    order by (team_slug is not null and team_slug = any(approves_teams)) desc, display_name`, [team ?? null, includeInactive]);
}

/** A Start→End this much longer than the Total (and by more than half of it) is treated as a window, not as verified time. */
export const LOOSE_SPAN_MINUTES = 30;

export const scheduleFor = (base: Schedule, p: Person): Schedule => ({ ...base, ...(p.shift ?? {}), timezone: base.timezone });

export interface RecordRow {
  id: number; record_key: string; kind: 'asana_custom' | 'asana_native'; task_gid: string; task_name: string; parent_gid: string | null; person_gid: string | null; owner_gid: string | null;
  work_date: string | null; duration_minutes: number | null; raw_total: string | null; raw_start: string | null; raw_end: string | null; start_at: Date | null; end_at: Date | null;
  interval_minutes: number | null; discrepancy_minutes: number | null; parse_status: string; project_gid: string | null; field_gid: string | null; attribution_source: string | null;
  date_source: string | null; countable: boolean; reason_code: string; reason_detail: string; details: Record<string, unknown>; effective_projects: string[];
}
export interface SessionRow { id: number; timer_id: string | null; person_id: number; task_gid: string | null; task_name: string | null; kind: 'timer' | 'manual'; started_at: Date; ended_at: Date | null; note: string | null; readable: boolean }
export interface IdleRow { id: number; person_id: number; started_at: Date; ended_at: Date; reason: string; recorded_by_name: string }
export interface CompletedRow { gid: string; name: string; assignee_gid: string; completed_at: Date; /** the day the completion counts on (see loadRange) */ day: string }

/** What a task must have before work on it starts; anything missing lights the task up while it is in progress. */
export type MissingBeforeStart = 'estimate' | 'team_board' | 'brand' | 'description' | 'importance' | 'start';
export interface InProgressRow { gid: string; name: string; assignee_gid: string; raw_start: string | null; raw_estimate: string | null; missing: MissingBeforeStart[]; /** the day it was started (Start time typed, or last touched) */ started_day: string | null; /** the task's due date: a task due on a coming day is that day's, not today's */ due_on: string | null; /** its start date, when it runs over several days */ start_on: string | null }

const RECORD_COLS = `r.id, r.record_key, r.kind, r.task_gid, t.name as task_name, t.parent_gid, r.person_gid, r.owner_gid, r.work_date, r.duration_minutes, r.raw_total, r.raw_start, r.raw_end,
  r.start_at, r.end_at, r.interval_minutes, r.discrepancy_minutes, r.parse_status, r.project_gid, r.field_gid, r.attribution_source, r.date_source, r.countable, r.reason_code, r.reason_detail, r.details, t.effective_projects`;

/**
 * Someone who may view a team sees that team's people's work in whatever project it happened
 * (client projects are shared across teams). Otherwise rows are limited to the projects granted.
 */
export function readableFor(p: Principal, people: Person[]): string[] | null {
  // someone looking at their own page sees their own work wherever it sits
  if (people.length === 1 && people[0]?.id === p.person_id) return null;
  if (people.length && people.every((x) => !!x.team_slug && canViewTeam(p, x.team_slug))) return null;
  return readableProjects(p);
}

export async function loadRange(source: DataSource, people: Person[], from: string, to: string, p: Principal, tz: string) {
  const gids = people.map((x) => x.asana_user_gid).filter((g): g is string => !!g);
  const ids = people.map((x) => x.id);
  const readable = readableFor(p, people);
  const startMs = zonedToUtc(from, 0, tz);
  const endMs = zonedToUtc(addDays(to, 1), 0, tz);
  const leave = await q<{ person_id: number; day: string; note: string | null }>('select person_id, day::text as day, note from leave_days where source = $1 and person_id = any($2) and day between $3 and $4', [source, ids, from, to]);
  const breaks = await listBreaks(source, ids, from, to, tz);
  const [records, sessions, idle, completed, open] = await Promise.all([
    q<RecordRow>(`select ${RECORD_COLS} from time_records r join asana_tasks t on t.source = r.source and t.gid = r.task_gid
      where r.source = $1 and r.person_gid = any($2) and r.work_date between $3 and $4 and not t.deleted and ($5::text[] is null or t.effective_projects && $5)`, [source, gids, from, to, readable]),
    q<SessionRow>(`select s.id, s.timer_id, s.person_id, s.task_gid, s.task_name, s.kind, s.started_at, s.ended_at, s.note,
        (s.task_gid is null or $5::text[] is null or exists (select 1 from asana_tasks t where t.source = s.source and t.gid = s.task_gid and t.effective_projects && $5)) as readable
      from work_sessions s where s.source = $1 and s.person_id = any($2) and s.started_at < $4 and coalesce(s.ended_at, now()) > $3 order by s.started_at`,
    [source, ids, new Date(startMs), new Date(endMs), readable]),
    q<IdleRow>(`select i.id, i.person_id, i.started_at, i.ended_at, i.reason, u.name as recorded_by_name from idle_records i join users u on u.id = i.recorded_by
      where i.source = $1 and i.person_id = any($2) and i.started_at < $4 and i.ended_at > $3 order by i.started_at`, [source, ids, new Date(startMs), new Date(endMs)]),
    // Finished tasks, with the day their time is counted on. A finished task belongs to that day (see below), which can be
    // before or after the day it was ticked, so two weeks either side of the period are read.
    q<CompletedRow & { counted_day: string | null; due_on: string | null; start_on: string | null }>(`select gid, name, assignee_gid, completed_at, due_on::text as due_on, start_on::text as start_on,
        (select max(r.work_date)::text from time_records r where r.source = t.source and r.task_gid = t.gid and r.is_current and r.countable and r.work_date is not null) as counted_day
      from asana_tasks t where source = $1 and assignee_gid = any($2) and completed and not deleted
      and ((completed_at >= $3 and completed_at < $4) or due_on between $6::date and $7::date)
      and ($5::text[] is null or effective_projects && $5)`, [source, gids, new Date(startMs - 14 * 86400000), new Date(endMs + 14 * 86400000), readable, from, to]),
    // open tasks whose Status field (matched by the GID each project maps) says "In Progress"
    q<{ gid: string; name: string; assignee_gid: string; notes: string | null; modified_at: Date | null; due_on: string | null; start_on: string | null; start_typed_at: Date | null; custom_fields: AsanaCustomField[]; status_gids: string[]; start_gids: string[]; estimate_gids: string[]; dropdown_gids: string[]; importance_gids: string[]; kinds: string[] }>(`select t.gid, t.name, t.assignee_gid, t.notes, t.custom_fields, t.modified_at, t.due_on::text as due_on, t.start_on::text as start_on,
        (select max(s.created_at) from field_stories s where s.source = t.source and s.task_gid = t.gid and s.new_value is not null
           and s.field_gid in (select p.field_map->>'start_time' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'start_time')) as start_typed_at,
        array(select p.field_map->>'estimated_dropdown' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'estimated_dropdown') as dropdown_gids,
        array(select p.field_map->>'importance' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'importance') as importance_gids,
        array(select p.kind from projects p where p.gid = any(t.effective_projects)) as kinds,
        array(select p.field_map->>'status' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'status') as status_gids,
        array(select p.field_map->>'start_time' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'start_time') as start_gids,
        array(select p.field_map->>'estimated_time' from projects p where p.enabled and p.gid = any(t.effective_projects) and p.field_map ? 'estimated_time') as estimate_gids
      from asana_tasks t where t.source = $1 and t.assignee_gid = any($2) and not t.completed and not t.deleted and ($3::text[] is null or t.effective_projects && $3)
        and exists (select 1 from jsonb_array_elements(t.custom_fields) f where lower(coalesce(f->'enum_value'->>'name', f->>'display_value', '')) ~ '^in[ -]?progress$')`, [source, gids, readable]),
  ]);
  const value = (cf: AsanaCustomField[], ids: string[]) => ids.map((g) => rawFieldValue(cf.find((f) => f.gid === g))).find((v) => v !== null && v.trim() !== '') ?? null;
  const inProgress: InProgressRow[] = open.filter((t) => /^in[ -]?progress$/i.test((value(t.custom_fields, t.status_gids) ?? '').trim()))
    .map((t) => {
      const rawStart = value(t.custom_fields, t.start_gids);
      const rawEstimate = value(t.custom_fields, t.estimate_gids) ?? value(t.custom_fields, t.dropdown_gids);
      const missing: MissingBeforeStart[] = [];
      if (!['ok'].includes(parseEstimate(rawEstimate, 'minutes').status)) missing.push('estimate');
      if (!t.kinds.includes('team')) missing.push('team_board');
      if (!t.kinds.includes('brand')) missing.push('brand');
      if (!(t.notes ?? '').trim()) missing.push('description');
      if (value(t.custom_fields, t.importance_gids) === null) missing.push('importance');
      if (parseFieldClock(rawStart, tz).status !== 'ok') missing.push('start');
      // The day it was started: the day its Start time was typed, or — when Asana kept no record of that — the day the
      // task was last touched. A task nobody has touched since yesterday was not started today.
      const started = t.start_typed_at ?? t.modified_at;
      return { gid: t.gid, name: t.name, assignee_gid: t.assignee_gid, raw_start: rawStart, raw_estimate: rawEstimate, missing, started_day: started ? localDateOf(started.getTime(), tz) : null, due_on: t.due_on, start_on: t.start_on };
    });
  // A finished task shows on the day its work is counted on, not on the day someone got round to ticking it. One with no
  // counted time shows on the day the task's dates give (its due date; see taskDayOf), else the day it was ticked.
  const completedOn = completed.map((c) => ({ gid: c.gid, name: c.name, assignee_gid: c.assignee_gid, completed_at: c.completed_at, day: c.counted_day ?? taskDayOf(localDateOf(c.completed_at.getTime(), tz), c.due_on, c.start_on) }))
    .filter((c) => c.day >= from && c.day <= to);
  // Someone looking at their own page from their own account sees their time as they logged it; what a lead counted
  // instead is for those who may see the team.
  const own = people.length === 1 && people[0]?.id === p.person_id && !seesDecisions(p, people[0]?.team_slug ?? null);
  return { records: own ? records.map(asLogged) : records, sessions, idle, completed: completedOn, inProgress, leave, breaks, asLogged: own };
}

export function dayMetricsFor(person: Person, date: string, data: Awaited<ReturnType<typeof loadRange>>, schedule: Schedule, nowMs: number, asOfMs: number | null): PersonDayMetrics {
  const s = scheduleFor(schedule, person);
  const records: DayRecord[] = data.records.filter((r) => r.person_gid === person.asana_user_gid && r.work_date === date).map((r) => {
    const interval = r.start_at && r.end_at ? { start: r.start_at.getTime(), end: r.end_at.getTime() } : null;
    const intervals = r.start_at && Array.isArray(r.details?.intervals) ? (r.details.intervals as [number, number][]).map(([start, end]) => ({ start, end })) : undefined;
    // "2:03 → 5:44" with a Total of 83 min: the span says when the work fell, not that it filled it. Such a record is
    // recorded time, but only the Total is known, so it is not verified occupancy.
    const span = interval ? Math.round((interval.end - interval.start) / 60000) : 0;
    const loose = !!interval && !intervals?.length && r.duration_minutes !== null && span - r.duration_minutes > Math.max(LOOSE_SPAN_MINUTES, r.duration_minutes * 0.5);
    const est = typeof r.details?.estimateMinutes === 'number' ? r.details.estimateMinutes : null;
    const v = estimateVerdict(r.countable ? r.duration_minutes : null, est, s.estimateTolerancePct ?? 25, s.estimateGraceMinutes ?? 5);
    return { taskGid: r.task_gid, taskName: r.task_name, kind: r.kind, minutes: r.duration_minutes, countable: r.countable, interval: loose ? null : interval, intervals, window: loose ? (interval as { start: number; end: number }) : undefined,
      over: v.state === 'over' && !['approved', 'skipped', 'adjusted'].includes((r.details?.approval as { decision?: string } | undefined)?.decision ?? '') ? { pct: v.overPct as number, estimate: est as number } : undefined };
  });
  const sessions: DaySession[] = data.sessions.filter((x) => x.person_id === person.id).map((x) => ({
    taskGid: x.task_gid, taskName: x.readable ? x.task_name : '(restricted task)', kind: x.kind, start: x.started_at.getTime(), end: x.ended_at ? x.ended_at.getTime() : null,
  }));
  const idle: DayIdle[] = data.idle.filter((x) => x.person_id === person.id).map((x) => ({ start: x.started_at.getTime(), end: x.ended_at.getTime() }));
  const completed = data.completed.filter((c) => c.assignee_gid === person.asana_user_gid && c.day === date).map((c) => c.gid);
  // Tasks in progress describe the present, so they are only drawn on today's timeline: a block of the estimated
  // time starting at the Start time typed on the task.
  // The date on the task decides: a task whose dates are still ahead is not today's; one whose due date has passed is that
  // day's work left In Progress — listed under today's bar, never drawn on it.
  const planned = date !== localDateOf(nowMs, s.timezone) ? [] : data.inProgress.filter((t) => t.assignee_gid === person.asana_user_gid && !((t.start_on ?? t.due_on) && (t.start_on ?? t.due_on as string) > date)).map((t) => {
    const st = parseFieldClock(t.raw_start, s.timezone); const est = parseEstimate(t.raw_estimate, 'minutes');
    // left In Progress from an earlier day: its Start belongs to that day, so it is not a block on today's bar
    const overdue = t.due_on && t.due_on < date ? (t.started_day && t.started_day < t.due_on ? t.started_day : t.due_on) : undefined;
    const since = overdue ?? (t.started_day && t.started_day < date && !t.start_on ? t.started_day : undefined);
    return { taskGid: t.gid, taskName: t.name, start: st.status === 'ok' ? zonedToUtc(st.value.date ?? since ?? date, st.value.minutes, st.value.zone ?? s.timezone) : null, minutes: est.status === 'ok' ? est.minutes : null, missing: t.missing, ...(since ? { since } : {}) };
  });
  return computePersonDay({ date, schedule: s, nowMs, asOfMs, records, sessions, idle, completedTaskGids: completed, planned, onLeave: data.leave.some((l) => l.person_id === person.id && l.day === date),
    breaks: data.breaks.filter((b) => b.person_id === person.id).map((b) => ({ start: b.started_at.getTime(), end: b.ended_at.getTime() })) });
}

export async function teamDay(source: DataSource, team: string, date: string, asOfMs: number | null, p: Principal, schedule: Schedule, nowMs = Date.now()) {
  const people = await listPeople(team);
  const data = await loadRange(source, people, date, date, p, schedule.timezone);
  return people.map((person) => ({ person, metrics: dayMetricsFor(person, date, data, schedule, nowMs, asOfMs) }));
}

export interface TaskDetailRow {
  gid: string; name: string; notes: string | null; parent_gid: string | null; parent_name: string | null; permalink_url: string | null; completed: boolean; completed_at: Date | null;
  assignee_gid: string | null; assignee_name: string | null; custom_fields: { gid: string; display_value?: string | null; text_value?: string | null; enum_value?: { name?: string } | null }[]; effective_projects: string[];
}

export async function personTasks(source: DataSource, person: Person, from: string, to: string, p: Principal, tz: string) {
  const data = await loadRange(source, [person], from, to, p, tz);
  const gids = new Set<string>([...data.records.map((r) => r.task_gid), ...data.completed.map((c) => c.gid), ...data.sessions.filter((s) => s.readable && s.task_gid).map((s) => s.task_gid as string)]);
  const readable = readableFor(p, [person]);
  const tasks = gids.size ? await q<TaskDetailRow>(`select t.gid, t.name, t.notes, t.parent_gid, pt.name as parent_name, t.permalink_url, t.completed, t.completed_at, t.assignee_gid, t.assignee_name, t.custom_fields, t.effective_projects
      from asana_tasks t left join asana_tasks pt on pt.source = t.source and pt.gid = t.parent_gid
      where t.source = $1 and t.gid = any($2) and ($3::text[] is null or t.effective_projects && $3) order by coalesce(pt.name, t.name), t.parent_gid nulls first, t.name`, [source, [...gids], readable]) : [];
  const allRecords = tasks.length ? await q<RecordRow>(`select ${RECORD_COLS} from time_records r join asana_tasks t on t.source = r.source and t.gid = r.task_gid where r.source = $1 and r.task_gid = any($2) order by r.kind, r.id`, [source, tasks.map((t) => t.gid)]) : [];
  return { data, tasks, allRecords: data.asLogged ? allRecords.map(asLogged) : allRecords };
}

export function rangeDays(from: string, to: string) { return daysBetween(from, to); }

/** Asana user names seen in synced data (for "entered by" / owner labels). */
export async function asanaUserNames(source: DataSource): Promise<Map<string, string>> {
  const rows = await q<{ gid: string; name: string | null }>('select gid, name from asana_users where source = $1', [source]);
  const people = await q<{ asana_user_gid: string; display_name: string }>('select asana_user_gid, display_name from people where asana_user_gid is not null');
  const m = new Map<string, string>();
  for (const r of rows) if (r.name) m.set(r.gid, r.name);
  for (const r of people) m.set(r.asana_user_gid, r.display_name);
  return m;
}

/** Per-person totals over a date range (each day computed with the day rules, then summed). */
export async function teamRange(source: DataSource, team: string, from: string, to: string, p: Principal, schedule: Schedule, nowMs = Date.now()) {
  const people = await listPeople(team);
  const data = await loadRange(source, people, from, to, p, schedule.timezone);
  const days = daysBetween(from, to);
  return people.map((person) => {
    const metrics = days.map((d) => dayMetricsFor(person, d, data, schedule, nowMs, null));
    const last = metrics.filter((m) => m.lastVerifiedAt !== null).sort((a, b) => (b.lastVerifiedAt as number) - (a.lastVerifiedAt as number))[0];
    const worked = new Set([...data.records.filter((r) => r.person_gid === person.asana_user_gid && r.countable && (r.duration_minutes ?? 0) > 0).map((r) => r.task_gid),
      ...data.sessions.filter((x) => x.person_id === person.id && x.task_gid).map((x) => x.task_gid as string)]);
    const completed = new Set(data.completed.filter((c) => c.assignee_gid === person.asana_user_gid).map((c) => c.gid));
    return { person, days: metrics, total: sumMetrics(metrics), tasksWorked: worked.size, tasksCompleted: completed.size, lastVerifiedAt: last?.lastVerifiedAt ?? null, lastTask: last?.lastTask ?? null, running: metrics.find((m) => m.running)?.running ?? null };
  });
}

/** Records (or takes back) a day of leave for one person. Who may do it is checked by the caller. */
export async function setLeave(source: DataSource, personId: number, day: string, on: boolean, by: { id: number; name: string }, note: string | null) {
  if (on) await q(`insert into leave_days (source, person_id, day, note, recorded_by, recorded_by_name) values ($1,$2,$3,$4,$5,$6)
    on conflict (source, person_id, day) do update set note = excluded.note, recorded_by = excluded.recorded_by, recorded_by_name = excluded.recorded_by_name`, [source, personId, day, note && note.trim() ? note.trim().slice(0, 200) : null, by.id, by.name]);
  else await q('delete from leave_days where source = $1 and person_id = $2 and day = $3', [source, personId, day]);
}


/** The day the task's dates give to something that happened on `day`: a one-day task's due date; inside start → due for a task that runs over several days; the day itself for a task with no due date. */
export function taskDayOf(day: string, dueOn: string | null, startOn: string | null): string {
  if (!dueOn) return day;
  if (!startOn || startOn >= dueOn) return dueOn;
  return day < startOn ? startOn : day > dueOn ? dueOn : day;
}
