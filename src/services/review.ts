import { q } from '../db.js';
import { loadProjectConfigs } from '../asana/sync.js';
import { DEFAULT_REQUIREMENTS, type ProjectConfig } from '../asana/normalize.js';
import { estimateVerdict, formatMinutes } from '../lib/duration.js';
import type { Approval } from './approvals.js';
import type { Schedule } from '../lib/schedule.js';
import { workdaysInRange } from '../lib/schedule.js';
import { addDays, zonedToUtc } from '../lib/time.js';
import { canViewTeam, type Principal } from './auth.js';
import type { DataSource } from './settings.js';
import { asanaUserNames, dayMetricsFor, listPeople, loadRange, readableFor, type Person } from './team.js';

export type IssueCode =
  | 'missing_total' | 'invalid_total' | 'assumed_unit' | 'missing_description' | 'missing_start_end' | 'invalid_start_end'
  | 'missing_date' | 'unknown_entered_by' | 'completed_without_time' | 'worker_differs' | 'discrepancy' | 'field_conflict' | 'not_counted' | 'not_processed' | 'comment_mismatch' | 'missing_estimate' | 'over_estimate' | 'not_done';

/** `error`: the data must be fixed in Asana. `approval`: the data is fine but the time ran over the estimate and the manager has to approve it. */
export interface Issue { code: IssueCode; severity: 'error' | 'approval' | 'warning' | 'info'; detail: string; detailAr?: string }
export interface ReviewTask {
  gid: string; name: string; parentName: string | null; url: string | null; completed: boolean; projectName: string | null; teamSlug: string | null;
  ownerGid: string | null; ownerName: string | null; workerGid: string | null; workerName: string | null;
  rawTotal: string | null; minutes: number | null; rawStart: string | null; rawEnd: string | null; workDate: string | null; countable: boolean; reason: string | null;
  /** True while the task has been imported but its time record has not been built yet. */
  pending?: boolean;
  /**
   * Work that exists but is not in anyone's hours: no usable Total, no date, no owner… A Total of 0 (not done), a task
   * still being imported, and time a lead rejected or skipped are not part of it.
   */
  notCounted?: boolean;
  /** The Estimated time, and by how much the counted time passed it (0 when it did not; null without an estimate or a time). */
  estimateRaw?: string | null; estimateMinutes?: number | null; overMinutes?: number | null; overPct?: number | null;
  /** The time typed in Asana, when a lead has adjusted what is counted (`minutes` is then the adjusted time). */
  originalMinutes?: number | null;
  /** The entry has a time a lead may adjust or reject (flagged or not). */
  adjustable?: boolean;
  /** The entry the row is about, and a lead's decision on it (while the time is still the one decided on). */
  recordKey?: string | null;
  approval?: Approval | null;
  /** Counted time that is flagged (over its estimate, or something missing) and waits for a lead to approve or reject it. */
  awaiting?: boolean;
  /** Flagged, with no counted time to approve or reject: a lead may skip it. */
  skippable?: boolean;
  issues: Issue[];
}

interface Row {
  gid: string; name: string; notes: string | null; parent_name: string | null; permalink_url: string | null; completed: boolean; completed_at: Date | null; assignee_gid: string | null;
  effective_projects: string[]; record_key: string | null; person_gid: string | null; work_date: string | null; duration_minutes: number | null; raw_total: string | null;
  raw_start: string | null; raw_end: string | null; interval_minutes: number | null; discrepancy_minutes: number | null; parse_status: string | null; project_gid: string | null;
  countable: boolean | null; reason_code: string | null; reason_detail: string | null; details: Record<string, unknown> | null; attribution_source: string | null;
  native_minutes: number | null;
}

export async function reviewData(source: DataSource, p: Principal, schedule: Schedule, opts: { from: string; to: string; team?: string | null; personId?: number | null; nowMs?: number; warnMinutes?: number }) {
  const { from, to } = opts;
  const tz = schedule.timezone;
  const projects = await loadProjectConfigs();
  const enabled = [...projects.values()].filter((x) => x.enabled);
  const people = (await listPeople(opts.team ?? undefined)).filter((x) => !opts.personId || x.id === opts.personId)
    .filter((x) => p.is_admin || (!!x.team_slug && canViewTeam(p, x.team_slug)) || (p.projectAccess?.size ?? 0) > 0);
  const readable = readableFor(p, people);
  const scope = enabled.map((x) => x.gid).filter((g) => readable === null || readable.includes(g));
  // Work is matched to people (owner or recorded worker); an unfiltered admin view also shows unrostered people's tasks.
  const personGids = opts.team || opts.personId || !p.is_admin ? people.map((x) => x.asana_user_gid).filter(Boolean) : null;
  const names = await asanaUserNames(source);
  const startMs = zonedToUtc(from, 0, tz);
  const endMs = zonedToUtc(addDays(to, 1), 0, tz);

  const rows = scope.length ? await q<Row>(`select t.gid, t.name, t.notes, pt.name as parent_name, t.permalink_url, t.completed, t.completed_at, t.assignee_gid, t.effective_projects,
        r.record_key, r.person_gid, r.work_date, r.duration_minutes, r.raw_total, r.raw_start, r.raw_end, r.interval_minutes, r.discrepancy_minutes, r.parse_status, r.project_gid,
        r.countable, r.reason_code, r.reason_detail, r.details, r.attribution_source,
        (select sum(n.duration_minutes)::int from time_records n where n.source = t.source and n.task_gid = t.gid and n.kind = 'asana_native' and n.countable) as native_minutes
      from asana_tasks t
      left join asana_tasks pt on pt.source = t.source and pt.gid = t.parent_gid
      left join time_records r on r.source = t.source and r.task_gid = t.gid and r.kind = 'asana_custom' and (r.is_current or r.work_date between $5 and $6)
      where t.source = $1 and not t.deleted and t.effective_projects && $2
        and ((t.completed_at >= $3 and t.completed_at < $4) or (r.work_date between $5 and $6)
             or (r.work_date is null and not t.completed and btrim(coalesce(r.raw_total, '')) <> '' and t.modified_at >= $3 and t.modified_at < $4))
        and ($7::text[] is null or t.assignee_gid = any($7) or r.person_gid = any($7))
      order by t.completed desc, t.name`, [source, scope, new Date(startMs), new Date(endMs), from, to, personGids]) : [];

  const tasks: ReviewTask[] = rows.map((r) => buildReviewTask(r, projects, names, opts.warnMinutes ?? 15, schedule.estimateTolerancePct ?? 25, schedule.estimateGraceMinutes ?? 5));

  // coverage gaps per person per workday
  const data = await loadRange(source, people, from, to, p, tz);
  const now = opts.nowMs ?? Date.now();
  const coverage: { person: Person; date: string; scheduled: number; verified: number; idle: number; uncovered: number }[] = [];
  for (const person of people) {
    for (const d of workdaysInRange(from, to, schedule)) {
      const m = dayMetricsFor(person, d, data, schedule, now, null);
      // against what was expected by now of the day's target (8 h), not against unrecorded clock time
      if (m.expectedSoFarMinutes > 0) coverage.push({ person, date: d, scheduled: m.expectedSoFarMinutes, verified: m.recordedMinutes, idle: m.idleMinutes, uncovered: Math.max(0, m.expectedSoFarMinutes - m.recordedMinutes - m.idleMinutes) });
    }
  }

  const summary = people.map((person) => {
    // a task belongs to its owner; whoever typed the time (often a reviewer) is not the one whose data needs fixing
    const mine = tasks.filter((t) => t.ownerGid === person.asana_user_gid);
    const needsFix = mine.filter((t) => t.issues.some((i) => i.severity === 'error'));
    const needsApproval = mine.filter((t) => t.issues.some((i) => i.severity === 'approval')).length;
    const gaps = coverage.filter((c) => c.person.id === person.id && c.uncovered > 0);
    const awaiting = mine.filter((t) => t.awaiting);
    return { person, tasks: mine.length, counted: mine.filter((t) => t.countable && (t.minutes ?? 0) > 0).length, notCounted: mine.filter((t) => t.notCounted).length, complete: mine.length - needsFix.length, needsFix: needsFix.length, needsApproval, awaiting: awaiting.length, awaitingMinutes: awaiting.reduce((a, t) => a + (t.minutes ?? 0), 0), uncoveredMinutes: gaps.reduce((s, g) => s + g.uncovered, 0), gapDays: gaps.length };
  });
  return { tasks, coverage, summary, people };
}

function buildReviewTask(r: Row, projects: Map<string, ProjectConfig>, names: Map<string, string>, warnMinutes: number, tolerancePct: number, graceMinutes: number): ReviewTask {
  const project = (r.project_gid && projects.get(r.project_gid)) || r.effective_projects.map((g) => projects.get(g)).find((x) => x?.enabled) || null;
  const req = { ...DEFAULT_REQUIREMENTS, ...(project?.requirements ?? {}) };
  const issues: Issue[] = [];
  if (r.record_key === null) {
    // Imported but not processed yet: say so instead of reporting fields as empty.
    return {
      gid: r.gid, name: r.name, parentName: r.parent_name, url: r.permalink_url, completed: r.completed, projectName: project?.name ?? null, teamSlug: project?.teamSlug ?? null,
      ownerGid: r.assignee_gid, ownerName: r.assignee_gid ? names.get(r.assignee_gid) ?? r.assignee_gid : null, workerGid: null, workerName: null,
      rawTotal: null, minutes: null, rawStart: null, rawEnd: null, workDate: null, countable: false, reason: null, pending: true,
      issues: [{ code: 'not_processed', severity: 'warning', detail: 'Not processed yet — the import is still running; this is not a data problem' }],
    };
  }
  // A Total of 0 is how the team marks a recurring task that was not done that day. There is nothing to count and
  // nothing wrong with it: no description, estimate or times are expected of work that did not happen.
  if (r.parse_status === 'zero') {
    return {
      gid: r.gid, name: r.name, parentName: r.parent_name, url: r.permalink_url, completed: r.completed, projectName: project?.name ?? null, teamSlug: project?.teamSlug ?? null,
      ownerGid: r.assignee_gid, ownerName: r.assignee_gid ? names.get(r.assignee_gid) ?? r.assignee_gid : null, workerGid: r.person_gid, workerName: (r.details?.enteredByName as string | null | undefined) ?? null,
      rawTotal: r.raw_total, minutes: 0, rawStart: r.raw_start, rawEnd: r.raw_end, workDate: r.work_date, countable: !!r.countable, reason: r.reason_detail,
      issues: [{ code: 'not_done', severity: 'info', detail: 'Total time is 0: not done that day — nothing to count and nothing to fix', detailAr: 'الـ Total time صفر: ماتعملتش في اليوم ده — مفيش حاجة تتحسب ولا حاجة تتصلح' }],
    };
  }
  const blankTotal = r.parse_status === 'blank' || r.parse_status === null;
  const hasNative = (r.native_minutes ?? 0) > 0;
  if (req.total_time && blankTotal && hasNative) issues.push({ code: 'missing_total', severity: 'info', detail: `Total time empty; ${r.native_minutes} min recorded as native Asana time entries` });
  else if (req.total_time && blankTotal && typeof r.details?.suggestedMinutes === 'number') issues.push({ code: 'missing_total', severity: 'error',
    detail: `Total time is empty — not counted. (Start→End suggests about ${r.details.suggestedMinutes} min: write the real time in Asana)`,
    detailAr: `الـ Total time فاضي — مش محسوب. (الـ Start→End بيقول حوالي ${r.details.suggestedMinutes} دقيقة: اكتب الوقت الحقيقي في Asana)` });
  else if (req.total_time && blankTotal) issues.push({ code: 'missing_total', severity: 'error', detail: 'Total time is empty', detailAr: 'الـ Total time فاضي' });
  if (r.parse_status === 'invalid') issues.push({ code: 'invalid_total', severity: 'error', detail: `Total time "${r.raw_total}" cannot be read`, detailAr: `الـ Total time "${r.raw_total}" مش مقروء` });
  const parseNotes = (r.details?.parseNotes as string[] | undefined) ?? [];
  // a bare number ("25") is minutes by the project's own setting: that is a rule, not a guess worth flagging
  const bareByRule = (project?.options.bareUnit ?? 'minutes') !== 'auto' && parseNotes.every((n) => !n.includes('assumed') || n.startsWith('unit not given'));
  if (!bareByRule && parseNotes.some((n) => n.includes('assumed'))) issues.push({ code: 'assumed_unit', severity: 'warning', detail: `"${r.raw_total}": ${parseNotes.join('; ')}` });
  // Estimated time: it has to be there, and the time taken may run over it by the allowance at most.
  const estimate = typeof r.details?.estimateMinutes === 'number' ? r.details.estimateMinutes : null;
  const estRaw = (r.details?.estimateRaw as string | null | undefined) ?? null;
  if (req.estimate && estimate === null && (!blankTotal || r.completed)) issues.push(estRaw && estRaw.trim() ? { code: 'missing_estimate', severity: 'error', detail: `Estimated time "${estRaw}" cannot be read`, detailAr: `الـ Estimated time "${estRaw}" مش مقروء` }
    : { code: 'missing_estimate', severity: 'error', detail: 'Estimated time is empty', detailAr: 'الـ Estimated time فاضي' });
  const verdict = estimateVerdict(r.countable ? r.duration_minutes : null, estimate, tolerancePct, graceMinutes);
  if (verdict.state === 'over') issues.push({ code: 'over_estimate', severity: 'approval',
    detail: `Took ${formatMinutes(r.duration_minutes as number)} against an estimate of ${formatMinutes(estimate as number)} (+${verdict.overPct}%): needs approval`,
    detailAr: `خدت ${r.duration_minutes} دقيقة والمتوقع ${estimate} دقيقة (+${verdict.overPct}%): محتاجة موافقة` });
  if (req.description && !(r.notes ?? '').trim()) issues.push({ code: 'missing_description', severity: 'error', detail: 'Task description is empty', detailAr: 'وصف التاسك (description) فاضي' });
  if (req.start_end) {
    if (!(r.raw_start ?? '').trim() || !(r.raw_end ?? '').trim()) issues.push({ code: 'missing_start_end', severity: 'error', detail: 'Start or End time is empty' });
    // with no day established yet (an open task waiting for completion) the times cannot be placed: not a fault of theirs
    else if (r.interval_minutes === null && r.work_date) issues.push({ code: 'invalid_start_end', severity: 'error', detail: ((r.details?.intervalNotes as string[] | undefined) ?? []).join('; ') || 'Start/End could not be used' });
  }
  // an open task whose time Asana kept no change record for is not a mistake: it is counted when the task is completed
  if (req.date && !blankTotal && r.parse_status !== 'invalid' && !r.work_date && !r.completed && r.reason_code === 'no_date') issues.push({ code: 'missing_date', severity: 'info',
    detail: 'The task is still open: its time will be counted on the day it is completed', detailAr: 'التاسك لسه مفتوحة: وقتها هيتحسب يوم ما تتقفل' });
  else if (req.date && !blankTotal && r.parse_status !== 'invalid' && !r.work_date) issues.push({ code: 'missing_date', severity: 'error', detail: 'No work date can be established', detailAr: 'مش معروف يوم الشغل' });
  if (!blankTotal && r.parse_status !== 'invalid' && !r.person_gid) issues.push({ code: 'unknown_entered_by', severity: 'error', detail: 'The task has no assignee: time is counted for the task owner only, so assign it in Asana', detailAr: 'التاسك مالهاش صاحب (assignee): الوقت بيتحسب لصاحب التاسك بس، فلازم تتعمل assign في Asana' });
  if (r.completed && !hasNative && (blankTotal || r.parse_status === 'invalid')) issues.push({ code: 'completed_without_time', severity: 'error', detail: 'Completed task has no usable time', detailAr: 'التاسك اتقفلت من غير وقت مقروء' });
  const enteredBy = (r.details?.enteredByGid as string | null | undefined) ?? null;
  // who typed the value is shown in its own column; it is not an issue (a reviewer enters most of the team's times)
  if (r.details?.correctedBy) issues.push({ code: 'worker_differs', severity: 'info', detail: `Value later corrected by ${r.details.correctedBy as string}` });
  // From–to ranges the owner wrote in comments, summed. When they agree with the Total, a longer Start→End span is
  // explained by the gaps between the ranges and is not reported.
  const commentMinutes = typeof r.details?.commentMinutes === 'number' ? r.details.commentMinutes : null;
  const commentDiff = typeof r.details?.commentDiff === 'number' ? r.details.commentDiff : null;
  const commentAgrees = commentDiff !== null && Math.abs(commentDiff) < Math.max(1, warnMinutes);
  const signed = commentDiff === null ? '' : `${commentDiff > 0 ? '+' : ''}${commentDiff}`;
  // Start→End less the noted pauses still longer than the Total: normal, other things happened in between
  if (commentDiff !== null && !commentAgrees && r.details?.commentMode === 'pauses' && commentDiff > 0) { /* nothing to report */ }
  else if (commentDiff !== null && !commentAgrees && r.details?.commentMode === 'pauses') issues.push({ code: 'comment_mismatch', severity: 'warning',
    detail: `Start→End less the pauses noted in the comments is ${commentMinutes} min, Total time says ${r.duration_minutes} min (${signed}); the Total is what is counted`,
    detailAr: `من البداية للنهاية ناقص التوقفات المكتوبة في الكومنتات = ${commentMinutes} دقيقة، والـ Total time مكتوب ${r.duration_minutes} دقيقة (${signed})؛ المحسوب هو الـ Total` });
  // listed spans shorter than the Total: usually a log that was not kept to the end — worth knowing, not a mistake
  else if (commentDiff !== null && !commentAgrees && commentDiff < 0) issues.push({ code: 'comment_mismatch', severity: 'info',
    detail: `The comments account for ${commentMinutes} of the ${r.duration_minutes} min in Total time (${signed})`,
    detailAr: `الكومنتات مغطية ${commentMinutes} دقيقة بس من ${r.duration_minutes} دقيقة في الـ Total time (${signed})` });
  else if (commentDiff !== null && !commentAgrees) issues.push({ code: 'comment_mismatch', severity: 'warning',
    detail: `Time ranges in the comments add up to ${commentMinutes} min, more than the ${r.duration_minutes} min in Total time (${signed}); the Total is what is counted`,
    detailAr: `الفترات المكتوبة في الكومنتات مجموعها ${commentMinutes} دقيقة، أكتر من الـ Total time (${r.duration_minutes} دقيقة) بـ ${signed}؛ المحسوب هو الـ Total` });
  // an explicit log in the comments stood in for an empty Total: counted, but a lead has to accept it
  if (r.details?.derivedFromComment) issues.push({ code: 'missing_total', severity: 'error', detail: `Total time is empty: ${r.duration_minutes} min taken from the time ranges in the comments — approve it, or fill the Total in Asana`,
    detailAr: `الـ Total time فاضي: اتاخد ${r.duration_minutes} دقيقة من الفترات المكتوبة في الكومنتات — وافق عليها أو اكتب الـ Total في Asana` });
  if (r.details?.dateFromComment) issues.push({ code: 'not_counted', severity: 'info', detail: 'Total typed on a later day: counted on the day the time ranges were commented',
    detailAr: 'الـ Total اتكتب في يوم بعده: اتحسب على اليوم اللي اتكتبت فيه الفترات في الكومنت' });
  // A Start→End longer than the Total is normal (other tasks, meetings and breaks fall in between) and is not reported.
  // Only a Total longer than its own Start→End cannot be right as typed.
  if (r.discrepancy_minutes !== null && r.interval_minutes !== null && r.discrepancy_minutes <= -Math.max(1, warnMinutes) && !commentAgrees) issues.push({ code: 'discrepancy', severity: 'warning',
    detail: `Total ${r.duration_minutes} min is longer than its Start→End of ${r.interval_minutes} min (${r.discrepancy_minutes})`,
    detailAr: `الـ Total (${r.duration_minutes} دقيقة) أطول من الـ Start→End نفسه (${r.interval_minutes} دقيقة)` });
  if (r.details?.completionDay === 'earlier_day') issues.push({ code: 'not_counted', severity: 'info', detail: 'Asana kept no record of when the time was typed, and Start→End is later than the completion time: counted on the working day before the task was completed',
    detailAr: 'Asana مسجّلش إمتى الوقت اتكتب، والـ Start→End بعد وقت قفل التاسك: اتحسب على يوم الشغل اللي قبل يوم القفل' });
  else if (r.details?.dateFromCompletion) issues.push({ code: 'not_counted', severity: 'info', detail: 'Asana kept no record of when the time was typed: counted on the day the task was completed',
    detailAr: 'Asana مسجّلش إمتى الوقت اتكتب: اتحسب على يوم ما التاسك اتقفلت' });
  if (r.details?.suspectSwap) issues.push({ code: 'discrepancy', severity: 'warning', detail: `Total time "${r.raw_total}" looks like a clock time and End time "${r.raw_end}" like a duration — the two may be in each other's fields; counted as typed`,
    detailAr: `الـ Total time "${r.raw_total}" شكله ساعة والـ End time "${r.raw_end}" شكله مدة — ممكن يكونوا مكتوبين مكان بعض؛ اتحسب زي ما هو مكتوب` });
  if (r.details?.autoFix) issues.push({ code: 'not_counted', severity: 'info', detail: `${r.details.autoFix as string} — corrected automatically` });
  const seen = typeof r.details?.evidenceDay === 'string' ? r.details.evidenceDay : null;
  if (r.details?.dateFromDue) issues.push({ code: 'not_counted', severity: 'info', detail: `Typed or ticked on another day${seen ? ` (${seen})` : ''}: counted on the task's due date`, detailAr: `الوقت اتكتب أو التاسك اتقفلت في يوم تاني${seen ? ` (${seen})` : ''}: اتحسبت على تاريخ التاسك (Due date)` });
  if (r.details?.dateFromStartOn) issues.push({ code: 'not_counted', severity: 'info', detail: `Typed before the task's start date${seen ? ` (${seen})` : ''}: counted on its start date`, detailAr: `اتكتب قبل تاريخ بداية التاسك${seen ? ` (${seen})` : ''}: اتحسبت على تاريخ البداية` });
  if (typeof r.details?.splitFromDay === 'string') issues.push({ code: 'not_counted', severity: 'info', detail: `Part of the Total typed on ${r.details.splitFromDay}: the time the comment logs on this day`, detailAr: `جزء من الـTotal اللي اتكتب يوم ${r.details.splitFromDay}: الوقت اللي الكومنت كاتبه لليوم ده` });
  if (r.details?.closedLate) issues.push({ code: 'not_counted', severity: 'info', detail: 'Closed on a later day: counted on the day the task was started', detailAr: 'اتقفلت في يوم بعدها: اتحسبت على اليوم اللي التاسك بدأت فيه' });
  if (r.details?.overnight) issues.push({ code: 'not_counted', severity: 'info', detail: 'Ran past midnight: counted on the day it started', detailAr: 'عدّت نص الليل: اتحسبت على يوم بدايتها' });
  if (r.details?.dateFromStart) issues.push({ code: 'not_counted', severity: 'info', detail: 'Total typed after midnight: counted on the day the Start time was entered', detailAr: 'الـTotal اتكتب بعد نص الليل: اتحسبت على اليوم اللي اتكتب فيه وقت البداية' });
  if (r.details?.dateInferred) issues.push({ code: 'not_counted', severity: 'info', detail: 'Logged the next day (entered before its own start time): counted on the previous working day' });
  if (r.details?.possibleCorrection) issues.push({ code: 'not_counted', severity: 'info', detail: 'The owner entered time on this task on more than one day: each day is counted (check it is new work, not a late correction)' });
  if (r.details?.fieldConflict) issues.push({ code: 'field_conflict', severity: 'warning', detail: 'Two projects\' Total time fields hold different values' });
  if (r.countable === false && !issues.some((i) => i.severity === 'error' || i.code === 'missing_date') && r.reason_detail) issues.push({ code: 'not_counted', severity: 'warning', detail: r.reason_detail });
  // A lead's decision settles the entry: approved time counts as it is and is no longer flagged; rejected time is out.
  const approval = (r.details?.approval as Approval | undefined) ?? null;
  const flagged = issues.some((i) => i.severity === 'error' || i.severity === 'approval');
  let shown = issues;
  if (approval?.decision === 'approved') shown = [...issues.filter((i) => i.severity !== 'error' && i.severity !== 'approval' && i.code !== 'not_counted'),
    { code: 'not_counted', severity: 'info', detail: `Approved by ${approval.by}${approval.note ? `: ${approval.note}` : ''}`, detailAr: `وافق عليها ${approval.by}${approval.note ? `: ${approval.note}` : ''}` }];
  else if (approval?.decision === 'adjusted') shown = [...issues.filter((i) => i.severity !== 'error' && i.severity !== 'approval' && i.code !== 'not_counted'),
    { code: 'not_counted', severity: 'info', detail: `Adjusted by ${approval.by}: ${formatMinutes(approval.minutes ?? 0)} counted instead of ${formatMinutes(Number(r.details?.originalMinutes ?? 0))}${approval.note ? ` — ${approval.note}` : ''}`,
      detailAr: `عدّلها ${approval.by}: اتحسب ${formatMinutes(approval.minutes ?? 0, 'ar')} بدل ${formatMinutes(Number(r.details?.originalMinutes ?? 0), 'ar')}${approval.note ? ` — ${approval.note}` : ''}` }];
  else if (approval?.decision === 'skipped') shown = [...issues.filter((i) => i.severity !== 'error' && i.severity !== 'approval'),
    { code: 'not_counted', severity: 'info', detail: `Skipped by ${approval.by}${approval.note ? `: ${approval.note}` : ''}`, detailAr: `اتخطّاها ${approval.by}${approval.note ? `: ${approval.note}` : ''}` }];
  else if (approval?.decision === 'rejected') shown = [{ code: 'not_counted', severity: 'info', detail: `Rejected by ${approval.by}${approval.note ? `: ${approval.note}` : ''} — not counted`, detailAr: `رفضها ${approval.by}${approval.note ? `: ${approval.note}` : ''} — مش محسوبة` }];
  return {
    recordKey: r.record_key, approval, awaiting: !approval && !!r.countable && (r.duration_minutes ?? 0) > 0 && flagged,
    originalMinutes: typeof r.details?.originalMinutes === 'number' ? r.details.originalMinutes : null,
    estimateRaw: estRaw, estimateMinutes: estimate,
    overMinutes: estimate !== null && r.countable && r.duration_minutes !== null ? Math.max(0, r.duration_minutes - estimate) : null,
    overPct: estimate !== null && estimate > 0 && r.countable && r.duration_minutes !== null && r.duration_minutes > estimate ? Math.round(((r.duration_minutes - estimate) / estimate) * 100) : null,
    adjustable: r.parse_status === 'ok' && Number(r.details?.originalMinutes ?? r.duration_minutes ?? 0) > 0,
    notCounted: !r.countable && !['rejected', 'skipped'].includes(approval?.decision ?? ''),
    // flagged with no counted time behind it: there is nothing to approve or reject, it can only be fixed or skipped
    skippable: !approval && flagged && !(!!r.countable && (r.duration_minutes ?? 0) > 0),
    gid: r.gid, name: r.name, parentName: r.parent_name, url: r.permalink_url, completed: r.completed, projectName: project?.name ?? null, teamSlug: project?.teamSlug ?? null,
    ownerGid: r.assignee_gid, ownerName: r.assignee_gid ? names.get(r.assignee_gid) ?? r.assignee_gid : null,
    workerGid: enteredBy ?? r.person_gid, workerName: (r.details?.enteredByName as string | null | undefined) ?? (r.person_gid ? names.get(r.person_gid) ?? r.person_gid : null),
    rawTotal: r.raw_total, minutes: r.duration_minutes, rawStart: r.raw_start, rawEnd: r.raw_end, workDate: r.work_date, countable: !!r.countable, reason: r.reason_detail, issues: shown,
  };
}
