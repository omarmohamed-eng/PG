import { parseDuration, parseEstimate, type DurationResult } from '../lib/duration.js';
import { parseTimeOfDay as parseClock, zonedToUtc, localDateOf, localMinutesOf, addDays, weekdayOf } from '../lib/time.js';
import { parseDatedWorkLog, parseTimeRanges, pausesFromEvents, mergeRanges, type WorkLog } from '../lib/time-ranges.js';

export interface AsanaCustomField {
  gid: string;
  name?: string;
  type?: string;
  resource_subtype?: string;
  display_value?: string | null;
  text_value?: string | null;
  number_value?: number | null;
  enum_value?: { gid?: string; name?: string } | null;
}

export interface AsanaTaskData {
  gid: string;
  name: string;
  notes?: string | null;
  assignee?: { gid: string; name?: string } | null;
  completed?: boolean;
  completed_at?: string | null;
  /** When the task was created in Asana (a Start time no story wrote was filled in then). */
  created_at?: string | null;
  due_on?: string | null;
  /** The task's start date: earlier than the due date, the task runs over several days. */
  start_on?: string | null;
  parent?: { gid: string; name?: string } | null;
  permalink_url?: string | null;
  modified_at?: string | null;
  memberships?: { project?: { gid: string; name?: string } | null }[];
  custom_fields?: AsanaCustomField[];
}

export type FieldKey = 'total_time' | 'estimated_time' | 'estimated_dropdown' | 'start_time' | 'end_time' | 'importance' | 'status';
export const FIELD_KEYS: FieldKey[] = ['total_time', 'estimated_time', 'estimated_dropdown', 'start_time', 'end_time', 'importance', 'status'];
export type FieldMap = Partial<Record<FieldKey, string>>;

export interface Requirements { total_time: boolean; description: boolean; start_end: boolean; date: boolean; estimate: boolean }
export const DEFAULT_REQUIREMENTS: Requirements = { total_time: true, description: true, start_end: false, date: true, estimate: true };

export interface ProjectOptions { attributionFallback: 'none' | 'assignee'; dateFallback: 'none' | 'completed_at' | 'due_on'; bareUnit?: 'auto' | 'minutes' | 'hours' }
// Real Yammak/Data Tasks entries use bare numbers like "10" or "15" next to "10m": they mean minutes.
export const DEFAULT_OPTIONS: ProjectOptions = { attributionFallback: 'none', dateFallback: 'none', bareUnit: 'minutes' };

export interface ProjectConfig {
  gid: string;
  name: string;
  enabled: boolean;
  priority: number;
  teamSlug: string | null;
  /** `team`: a team's own board (Data Tasks…). `brand`: the client the work is for (AIVI, Yammak…). A task belongs on one of each. */
  kind?: 'team' | 'brand';
  fieldMap: FieldMap;
  requirements: Requirements;
  options: ProjectOptions;
}

export interface FieldStory { gid: string; fieldGid: string | null; createdByGid: string | null; createdByName: string | null; createdAt: number; newValue: string | null }
/** A comment on the task, text exactly as written in Asana. */
export interface TaskComment { gid: string; createdByGid: string | null; createdByName: string | null; createdAt: number; text: string }
export interface NativeEntry { gid: string; durationMinutes: number | null; enteredOn: string | null; createdByGid: string | null; attributableToGid: string | null }

export type ReasonCode =
  | 'ok'
  | 'zero'
  | 'blank_total'
  | 'invalid_total'
  | 'no_attribution'
  | 'no_date'
  | 'rejected'
  | 'superseded_by_native_entries'
  | 'native_no_duration'
  | 'native_no_attribution'
  | 'native_no_date';

export interface TimeRecordRow {
  recordKey: string;
  kind: 'asana_custom' | 'asana_native';
  taskGid: string;
  personGid: string | null;
  ownerGid: string | null;
  workDate: string | null;
  durationMinutes: number | null;
  rawTotal: string | null;
  rawStart: string | null;
  rawEnd: string | null;
  startAt: number | null;
  endAt: number | null;
  intervalMinutes: number | null;
  discrepancyMinutes: number | null;
  parseStatus: DurationResult['status'] | 'native';
  projectGid: string | null;
  fieldGid: string | null;
  attributionSource: string | null;
  dateSource: string | null;
  countable: boolean;
  /** The task's newest entry (or its only record). Lists that show one line per task use this one. */
  isCurrent: boolean;
  reasonCode: ReasonCode;
  reasonDetail: string;
  details: Record<string, unknown>;
}

/** The raw value Asana holds for a custom field, preserved exactly (including trailing spaces). */
export function rawFieldValue(cf: AsanaCustomField | undefined): string | null {
  if (!cf) return null;
  if (cf.type === 'text' || cf.resource_subtype === 'text') return cf.text_value ?? cf.display_value ?? null;
  if (cf.type === 'number' || cf.resource_subtype === 'number') return cf.number_value === null || cf.number_value === undefined ? (cf.display_value ?? null) : String(cf.number_value);
  if (cf.type === 'enum' || cf.resource_subtype === 'enum') return cf.enum_value?.name ?? cf.display_value ?? null;
  return cf.text_value ?? cf.display_value ?? null;
}

export const isBlank = (v: string | null | undefined) => v === null || v === undefined || v.trim() === '';

export function findField(task: AsanaTaskData, gid: string | undefined): AsanaCustomField | undefined {
  if (!gid) return undefined;
  return task.custom_fields?.find((f) => f.gid === gid);
}

export function ownProjectGids(task: AsanaTaskData): string[] {
  return (task.memberships ?? []).map((m) => m.project?.gid).filter((g): g is string => !!g);
}

/**
 * Projects that apply to a task, in priority order. Subtasks usually have no project
 * membership of their own, so they inherit the effective projects of their ancestors.
 */
export function applicableProjects(effectiveProjectGids: string[], projects: Map<string, ProjectConfig>): ProjectConfig[] {
  const seen = new Set<string>();
  const list: { p: ProjectConfig; idx: number }[] = [];
  effectiveProjectGids.forEach((g, idx) => {
    const p = projects.get(g);
    if (p && p.enabled && !seen.has(g)) { seen.add(g); list.push({ p, idx }); }
  });
  return list.sort((a, b) => a.p.priority - b.p.priority || a.idx - b.idx).map((x) => x.p);
}

export interface ResolvedField { project: ProjectConfig; fieldGid: string; raw: string | null; present: boolean }

/**
 * Picks the Total time value from the field configured for the task's applicable project
 * membership. If that project's field is blank but another applicable project's mapped field
 * holds a value (a task can carry both "total time" and "Total time"), the filled one is used and
 * the choice is recorded. Field *names* are never used for matching.
 */
export function resolveMappedField(task: AsanaTaskData, applicable: ProjectConfig[], key: FieldKey) {
  const candidates: ResolvedField[] = [];
  for (const p of applicable) {
    const fieldGid = p.fieldMap[key];
    if (!fieldGid) continue;
    const cf = findField(task, fieldGid);
    candidates.push({ project: p, fieldGid, raw: rawFieldValue(cf), present: !!cf });
  }
  const chosen = candidates.find((c) => !isBlank(c.raw)) ?? candidates[0] ?? null;
  const others = candidates.filter((c) => c !== chosen);
  const conflict = others.some((c) => !isBlank(c.raw) && chosen && !isBlank(chosen.raw) && c.raw?.trim() !== chosen.raw?.trim());
  const fellBack = !!chosen && candidates[0] !== chosen;
  return { chosen, candidates, conflict, fellBack };
}

export interface BuildContext {
  projects: Map<string, ProjectConfig>;
  effectiveProjectGids: string[];
  stories: FieldStory[];
  native: NativeEntry[];
  /** Comments on the task; from–to time ranges written by the assignee are read as a work log. */
  comments?: TaskComment[];
  timezone: string;
  /** 0 = Sunday ... 6 = Saturday; used to place late-logged work on the previous working day. */
  workdays?: number[];
}

/**
 * Start/End as typed in Asana. "4:15" with no AM/PM is read as the afternoon for hours 1 to 7 — nobody on a 9-to-6
 * shift starts at 4 in the morning — so the work lands where it happened on the day's timeline. An explicit AM/PM
 * or a 24-hour time is never changed, and a wrong guess (a 7:30 start) is undone by the AM/PM correction below.
 */
export function parseFieldClock(raw: string | null | undefined, tz?: string) {
  const p = parseClock(raw, tz);
  if (p.status === 'ok' && !p.value.date && !p.value.explicit && p.value.minutes >= 60 && p.value.minutes < 480) p.value.minutes += 720;
  return p;
}

const parseTimeOfDay = parseFieldClock;

/** A value that is only a clock time ("9:50", "6:40 pm"): what an End time looks like, not a duration with units. */
const CLOCK_ONLY = /^\s*\d{1,2}\s*[:.;]\s*\d{2}\s*(am|pm|ص|م)?\s*$/i;

export function buildTimeRecords(task: AsanaTaskData, ctx: BuildContext): TimeRecordRow[] {
  const applicable = applicableProjects(ctx.effectiveProjectGids, ctx.projects);
  if (applicable.length === 0) return [];
  const ownerGid = task.assignee?.gid ?? null;
  const rows: TimeRecordRow[] = [];

  // ---- native Asana time tracking entries (dated + attributed by Asana itself)
  const nativeCountableFor = new Set<string>();
  for (const e of ctx.native) {
    const personGid = e.attributableToGid ?? e.createdByGid;
    let reasonCode: ReasonCode = 'ok';
    let reasonDetail = 'Native Asana time entry with date and attribution.';
    if (e.durationMinutes === null) { reasonCode = 'native_no_duration'; reasonDetail = 'Native time entry has no duration.'; }
    else if (!personGid) { reasonCode = 'native_no_attribution'; reasonDetail = 'Native time entry has no person attributed.'; }
    else if (!e.enteredOn) { reasonCode = 'native_no_date'; reasonDetail = 'Native time entry has no entered_on date.'; }
    const countable = reasonCode === 'ok';
    if (countable && personGid) nativeCountableFor.add(personGid);
    rows.push({
      recordKey: `native:${e.gid}`, kind: 'asana_native', taskGid: task.gid, personGid, ownerGid,
      workDate: e.enteredOn, durationMinutes: e.durationMinutes, rawTotal: e.durationMinutes === null ? null : String(e.durationMinutes),
      rawStart: null, rawEnd: null, startAt: null, endAt: null, intervalMinutes: null, discrepancyMinutes: null,
      parseStatus: 'native', projectGid: applicable[0]?.gid ?? null, fieldGid: null,
      attributionSource: e.attributableToGid ? 'native_attributable_to' : e.createdByGid ? 'native_created_by' : null,
      dateSource: e.enteredOn ? 'native_entered_on' : null, countable, isCurrent: false, reasonCode, reasonDetail, details: { entryGid: e.gid },
    });
  }

  // ---- custom "Total time" fields, resolved per applicable project membership
  const total = resolveMappedField(task, applicable, 'total_time');
  if (!total.chosen) return rows;
  const tz = ctx.timezone;
  const startNow = resolveMappedField(task, applicable, 'start_time').chosen;
  const endNow = resolveMappedField(task, applicable, 'end_time').chosen;
  // The estimate the work is measured against: the text field as typed, or the dropdown when the text field is empty.
  const estText = resolveMappedField(task, applicable, 'estimated_time').chosen?.raw ?? null;
  const estDrop = isBlank(estText) ? resolveMappedField(task, applicable, 'estimated_dropdown').chosen?.raw ?? null : null;
  const estRaw = !isBlank(estText) ? estText : !isBlank(estDrop) ? estDrop : null;
  const estBare = applicable[0]?.options.bareUnit ?? 'minutes';
  // a dropdown with several choices ticked ("1 hour, 2 hours"): the larger one is the allowance
  const dropChoices = isBlank(estText) && estRaw ? estRaw.split(/\s*,\s*/).map((x) => parseEstimate(x, estBare)).filter((x) => x.status === 'ok') : [];
  const estParsed = dropChoices.length > 1 ? { status: 'ok' as const, minutes: Math.max(...dropChoices.map((x) => x.minutes ?? 0)) } : parseEstimate(estRaw, estBare);
  const estimate = { estimateRaw: estRaw, estimateMinutes: estParsed.status === 'ok' ? estParsed.minutes : null, estimateSource: estRaw === null ? undefined : !isBlank(estText) ? 'text' : 'dropdown' };
  const candidateDetails = total.candidates.map((c) => ({ project: c.project.gid, projectName: c.project.name, fieldGid: c.fieldGid, raw: c.raw, present: c.present }));

  const previousWorkday = (date: string) => {
    const days = ctx.workdays ?? [0, 1, 2, 3, 4];
    let d = addDays(date, -1);
    for (let i = 0; i < 7 && !days.includes(weekdayOf(d)); i++) d = addDays(d, -1);
    return d;
  };
  interface RangedComment extends TaskComment { log: WorkLog; date: string; /** the comment named the day ("7/12", "امبارح") */ dateStated?: boolean }
  // Comments that say something about time on the task: from–to spans of work, pauses, "stopped at"/"back at" notes.
  // Only the assignee's own comments are used. A comment is about the day it names, or else the day it was written;
  // one that names several days is read as one part per day.
  const ranged: RangedComment[] = (ctx.comments ?? []).flatMap((c) => parseDatedWorkLog(c.text, localDateOf(c.createdAt, tz)).map((x) => ({ ...c, log: x.log, date: x.date, dateStated: x.stated || undefined })))
    .filter((c) => c.log.work.length + c.log.pauses.length + c.log.maybe.length + c.log.events.length > 0).sort((x, y) => x.createdAt - y.createdAt);
  // The owner's rule: the date on the task decides. A task with a due date is counted on that day — whenever the time
  // was typed or the task ticked, before or after. A task whose start date is earlier than its due date runs over
  // several days: its work stays on the day it was done (the day it was logged, or the day a comment names), kept
  // inside start → due.
  const dueOn = task.due_on ?? null;
  const startOn = dueOn && task.start_on && task.start_on < dueOn ? task.start_on : null;
  const taskDay = (day: string): string => (!dueOn ? day : !startOn ? dueOn : day < startOn ? startOn : day > dueOn ? dueOn : day);
  const firstTime = (c: RangedComment) => Math.min(...[...c.log.work, ...c.log.pauses, ...c.log.maybe].map((x) => x.start), ...c.log.events.map((x) => x.at));

  const makeRow = (a: {
    key: string; project: ProjectConfig; fieldGid: string; rawTotal: string | null; rawStart: string | null; rawEnd: string | null;
    personGid: string | null; attributionSource: string | null; workDate: string | null; dateSource: string | null; isCurrent: boolean; details: Record<string, unknown>;
    /** When the value was last typed that day; only set when the Start time was also typed that same day. */
    enteredAt?: number;
    /** When the Total was typed (always, for an entry from the change history). */
    typedAt?: number;
    /** The day the work is known to have started: its Start time was typed then, or the task was created then with it. */
    startedDay?: string;
    /** The day the End was typed, when that is later than the entry's day (an evening's work closed after midnight). */
    endDay?: string;
    /** Total time is empty but Start and End were filled that day: use their difference. */
    deriveFromInterval?: boolean;
    /** The assignee's comments holding from–to ranges for this entry. */
    comments?: RangedComment[];
    /** The comments were written on an earlier day than the Total: that day is when the work happened. */
    commentDate?: string;
    /** Total time is empty: use the sum of the commented ranges. */
    deriveFromComments?: boolean;
    /** No change record exists for the value: the day is the completion day, if Start→End ends by this moment. */
    completedAt?: number;
    /** Put the entry on the day the task's dates give (see `taskDay`), whatever day the evidence gives. */
    placeOnTaskDate?: boolean;
    /** Part of a Total typed on another day: the minutes the comments log on this entry's day. */
    minutesOverride?: number;
    splitNote?: string;
  }): TimeRecordRow => {
    const bare = a.project.options.bareUnit ?? 'minutes';
    // Recurring slip: the End time typed into Total time and the duration into End time ("9:15 | 35 Mins | 9:50",
    // which read literally is 9 h 50 min). Read the right way round when only that reading is consistent:
    // the duration fits inside Start→End. The raw values are stored exactly as typed.
    let useTotal = a.rawTotal; let useEnd = a.rawEnd; let swapped = false; let suspectSwap = false;
    if (!isBlank(a.rawTotal) && !isBlank(a.rawEnd) && CLOCK_ONLY.test(a.rawTotal as string) && !CLOCK_ONLY.test(a.rawEnd as string)) {
      const st = parseTimeOfDay(a.rawStart, tz); const asEnd = parseTimeOfDay(a.rawTotal, tz); const asDuration = parseDuration(a.rawEnd, bare);
      const span = (from: number, to: number) => (to > from ? to - from : to < 720 && to + 720 > from ? to + 720 - from : null);
      if (st.status === 'ok' && asEnd.status === 'ok' && asDuration.status === 'ok' && (asDuration.minutes ?? 0) > 0) {
        const fixedSpan = span(st.value.minutes, asEnd.value.minutes);
        const literalEnd = parseTimeOfDay(a.rawEnd, tz); const literalTotal = parseDuration(a.rawTotal, bare).minutes;
        const literalSpan = literalEnd.status === 'ok' ? span(st.value.minutes, literalEnd.value.minutes) : null;
        const literalOk = literalSpan !== null && literalTotal !== null && Math.abs(literalSpan - literalTotal) <= 30;
        const fits = fixedSpan !== null && fixedSpan <= 16 * 60 && (asDuration.minutes as number) <= fixedSpan + 5 && !literalOk;
        // confident when the duration fills most of the span; otherwise the values are left as typed and flagged for a look
        if (fits && (asDuration.minutes as number) * 2 >= (fixedSpan as number)) { useTotal = a.rawEnd; useEnd = a.rawTotal; swapped = true; }
        else if (fits) suspectSwap = true;
      }
    }
    const parsed = parseDuration(useTotal, bare);
    if (a.minutesOverride !== undefined && parsed.status === 'ok') { parsed.minutes = a.minutesOverride; if (a.splitNote) parsed.notes.push(a.splitNote); }
    const startParsed = parseTimeOfDay(a.rawStart, tz);
    let endParsed = parseTimeOfDay(useEnd, tz);
    // Recurring slip: the duration typed again in End time ("12:54 | 30m | 30m"). When it agrees with the Total (or
    // the Total is empty) the end is Start + that duration.
    let endWasDuration = false;
    if (!swapped && startParsed.status === 'ok' && endParsed.status === 'invalid') {
      const d = parseDuration(useEnd, bare);
      if (d.status === 'ok' && (d.minutes as number) > 0 && (parsed.status === 'blank' || (parsed.minutes !== null && Math.abs(parsed.minutes - (d.minutes as number)) <= 5))
        && startParsed.value.minutes + (d.minutes as number) <= 1440) {
        endParsed = { status: 'ok', raw: useEnd as string, value: { minutes: startParsed.value.minutes + (d.minutes as number), date: startParsed.value.date, explicit: true, zone: startParsed.value.zone } };
        endWasDuration = true;
      }
    }
    // a time zone named on one side ("1:15 ksa time" → "2:00") applies to both
    const zoneS = (startParsed.status === 'ok' && startParsed.value.zone) || (endParsed.status === 'ok' && endParsed.value.zone) || tz;
    const zoneE = (endParsed.status === 'ok' && endParsed.value.zone) || zoneS;
    let workDate = a.workDate; let dateSource = a.dateSource;
    if (startParsed.status === 'ok' && startParsed.value.date) { workDate = startParsed.value.date; dateSource = 'start_time_field'; }
    let startAt: number | null = null; let endAt: number | null = null; let intervalMinutes: number | null = null;
    const intervalNotes: string[] = [];
    let dateInferred = false;
    const comments = a.comments ?? [];
    let dateFromComment = false;
    if (comments.length && a.commentDate && dateSource === 'field_change_story') { workDate = a.commentDate; dateSource = 'comment_time_ranges'; dateFromComment = true; }
    // (Whether it was logged before its own start time — and so belongs to an earlier day — is decided further down,
    // once an AM/PM slip in the times has been read the way it was meant.)
    const lateCheck = !!a.enteredAt && !!workDate && dateSource === 'field_change_story' && startParsed.status === 'ok' && !startParsed.value.date;
    // Same slip in a comment: ranges that start after the moment the comment was written describe an earlier day.
    if (comments.length && workDate && !dateInferred && (dateSource === 'field_change_story' || dateSource === 'comment_time_ranges')
      && comments.every((c) => zonedToUtc(workDate as string, firstTime(c), tz) > c.createdAt)) {
      workDate = previousWorkday(workDate); dateSource = 'previous_workday_inferred'; dateInferred = true;
    }
    let autoFix: string | undefined;
    let overnightDay: string | undefined;
    let closedLate = false; let movedToStartDay = false;
    if (startParsed.status === 'ok' && endParsed.status === 'ok') {
      if (!workDate) intervalNotes.push('start/end are time-only and no date could be established');
      else {
        const sd = startParsed.value.date ?? workDate; const ed = endParsed.value.date ?? workDate;
        const sm = startParsed.value.minutes; const em = endParsed.value.minutes;
        const mk = (a1: number, b1: number) => ({ s: zonedToUtc(sd, a1, zoneS), e: zonedToUtc(ed, b1, zoneE) });
        const len = (x: { s: number; e: number }) => Math.round((x.e - x.s) / 60000);
        let iv = mk(sm, em);
        if (!startParsed.value.date && !endParsed.value.date) {
          // Recurring slip: AM/PM wrong or missing on one side ("3:25 pm" -> "4:50 am", "5:00 pm" -> "6:15").
          // Flip one side by 12 hours when that gives a sensible span; prefer the one that agrees with Total time.
          const flips: [string, { s: number; e: number }][] = [];
          if (em < 720) flips.push(['End time read as PM', mk(sm, em + 720)]);
          if (sm >= 720) flips.push(['Start time read as AM', mk(sm - 720, em)]);
          if (em >= 720) flips.push(['End time read as AM', mk(sm, em - 720)]);
          if (sm < 720) flips.push(['Start time read as PM', mk(sm + 720, em)]);
          // the two values in each other's place ("2:39 PM" → "2:33 PM", Total 6 min)
          if (em < sm && parsed.minutes !== null && Math.abs(sm - em - parsed.minutes) <= 5) flips.unshift(['Start and End times were swapped', mk(em, sm)]);
          const ok = flips.filter(([, c]) => c.e > c.s && len(c) <= 16 * 60);
          const near = (c: { s: number; e: number }) => (parsed.minutes === null ? 0 : Math.abs(len(c) - parsed.minutes));
          // equally good readings: the one nearer the middle of the working day
          const midday = zonedToUtc(sd, 13 * 60 + 30, tz); const off = (c: { s: number; e: number }) => Math.abs((c.s + c.e) / 2 - midday);
          const typedAt = a.typedAt; const real = (parsed.minutes ?? 0) > 0;
          // an evening's work closed after midnight: an End that is not after the Start on the entry's own day is on
          // the day it was typed ("11:00 PM → 1:10 AM")
          if (iv.e <= iv.s && a.endDay && a.endDay > ed) { const next = { s: iv.s, e: zonedToUtc(a.endDay, em, zoneE) }; if (next.e > next.s && len(next) <= 16 * 60) iv = next; }
          if (iv.e <= iv.s && ok.length) {
            const best = [...ok].sort((x, y) => near(x[1]) - near(y[1]) || off(x[1]) - off(y[1]))[0] as [string, { s: number; e: number }]; iv = best[1]; autoFix = best[0];
            // Read that way it would end after the moment it was typed: the work was done on an earlier day and the
            // task was closed late ("11:39 AM → 7:10 AM" typed at 5:49 PM the next day is yesterday, 11:39 AM → 7:10 PM).
            if (real && typedAt !== undefined && iv.e > typedAt + 15 * 60000) closedLate = true;
          } else if (iv.e <= iv.s && real && typedAt !== undefined && em < sm && zonedToUtc(ed, em, zoneE) <= typedAt + 15 * 60000) {
            // End earlier in the day than Start, no AM/PM reading possible ("11:00 PM → 1:10 AM"), and already past when it
            // was typed: the work ran past midnight. It is counted on the day it started.
            overnightDay = a.startedDay && a.startedDay < ed && a.startedDay >= addDays(ed, -7) ? a.startedDay : addDays(ed, -1);
            iv = { s: zonedToUtc(overnightDay, sm, zoneS), e: zonedToUtc(ed, em, zoneE) };
          }
          else if (iv.e > iv.s && parsed.minutes !== null && len(iv) - parsed.minutes >= 660) {
            const best = ok.find(([, c]) => Math.abs(len(c) - (parsed.minutes as number)) <= 30);
            if (best) { iv = best[1]; autoFix = best[0]; }
          }
        }
        if (iv.e <= iv.s) intervalNotes.push('end time is not after start time');
        else { startAt = iv.s; endAt = iv.e; intervalMinutes = len(iv); }
        if (overnightDay && startAt !== null) { workDate = overnightDay; dateSource = 'start_day_overnight'; intervalNotes.push('ran past midnight: counted on the day it started'); }
        // ...which is only concluded when the work is known to have started on an earlier, recent day (its Start time was
        // entered then). Times filled in ahead while the task is being started are common and prove nothing.
        if (closedLate && startAt !== null && endAt !== null && workDate && a.startedDay && a.startedDay < workDate && a.startedDay >= addDays(workDate, -7)) {
          const shift = zonedToUtc(a.startedDay, 0, tz) - zonedToUtc(workDate, 0, tz);
          workDate = a.startedDay; dateSource = 'task_start_day'; startAt += shift; endAt += shift; movedToStartDay = true;
        }
      }
    } else {
      if (startParsed.status === 'invalid') intervalNotes.push(`start time "${a.rawStart}" could not be read`);
      if (endParsed.status === 'invalid') intervalNotes.push(`end time "${a.rawEnd}" could not be read`);
      if (startParsed.status === 'blank' || endParsed.status === 'blank') intervalNotes.push('start or end time is blank');
    }
    // Logged before its own start time (e.g. typed at 10:39 for "3:45 pm - 7:20 pm"): the work was done on an
    // earlier day and logged late. It is placed on the previous working day and labelled as inferred. The start is
    // the one actually read: "11:40 PM" → "12:15 PM" typed at 12:46 PM is 11:40 AM that same day, not last night.
    if (lateCheck && !dateInferred && workDate && dateSource === 'field_change_story' && startParsed.status === 'ok'
      && (startAt ?? zonedToUtc(workDate, startParsed.value.minutes, zoneS)) > (a.enteredAt as number)) {
      const day = previousWorkday(workDate); const shift = zonedToUtc(day, 0, tz) - zonedToUtc(workDate, 0, tz);
      workDate = day; dateSource = 'previous_workday_inferred'; dateInferred = true;
      if (startAt !== null && endAt !== null) { startAt += shift; endAt += shift; }
    }
    if (swapped) autoFix = ['End time and Total time were typed in each other’s fields', autoFix].filter(Boolean).join('; ');
    if (endWasDuration) autoFix = ['End time held a duration: read as Start + duration', autoFix].filter(Boolean).join('; ');
    if (autoFix) intervalNotes.push(`${autoFix} (auto-corrected)`);
    // What the assignee's comments say about the day, read two ways:
    //  * "ranges": the from–to spans of work they listed, added up (overlaps once)
    //  * "pauses": Start→End minus the time away they noted ("stopped at 10:00" … "back at 10:16", "break from 1 to 1:30")
    // The Total time stays the counted value; whichever reading is closer to it says when the work happened.
    type Reading = { mode: 'ranges' | 'pauses'; spans: { start: number; end: number }[]; minutes: number; pauses?: { start: number; end: number }[] };
    const sum = (list: { start: number; end: number }[]) => list.reduce((n, x) => n + x.end - x.start, 0);
    // Ordered from the plainest reading to the most generous; with equal fit the earlier one is kept.
    const readings: Reading[] = [];
    // several spans typed straight into a time field ("2:30-2:45⏎3:45-4:30") are a work log too
    const inFields = [a.rawStart, useEnd].flatMap((v) => (v && /\d\s*(?:-|–|to)\s*\d/i.test(v) ? parseTimeRanges(v) : []));
    if (workDate && (comments.length || inFields.length)) {
      const maybe = comments.flatMap((c) => c.log.maybe); // meetings, waiting: in the Total for some people, not for others
      const work = mergeRanges([...comments.flatMap((c) => c.log.work), ...inFields]);
      if (work.length) readings.push({ mode: 'ranges', spans: work, minutes: sum(work) });
      if (maybe.length) { const all = mergeRanges([...work, ...maybe]); readings.push({ mode: 'ranges', spans: all, minutes: sum(all) }); }
      const away = mergeRanges([...comments.flatMap((c) => c.log.pauses), ...pausesFromEvents(comments.flatMap((c) => c.log.events))]);
      if (startAt !== null && endAt !== null) {
        const s0 = localMinutesOf(startAt, tz); const e0 = s0 + Math.round((endAt - startAt) / 60000);
        for (const list of [away, maybe.length ? mergeRanges([...away, ...maybe]) : []]) {
          const cut = list.map((x) => ({ start: Math.max(x.start, s0), end: Math.min(x.end, e0) })).filter((x) => x.end > x.start);
          if (!cut.length || e0 > 1440) continue;
          const spans: { start: number; end: number }[] = [];
          let from = s0;
          for (const x of cut) { if (x.start > from) spans.push({ start: from, end: x.start }); from = Math.max(from, x.end); }
          if (e0 > from) spans.push({ start: from, end: e0 });
          readings.push({ mode: 'pauses', spans, minutes: sum(spans), pauses: cut });
        }
      }
    }
    // Total time empty. The owner's rule: if the person did not state a time, none is invented from Start→End — the
    // entry is not counted and must be fixed (Start→End, less any noted pauses, is kept only as a hint). The one
    // exception is an explicit log: spans of work the assignee listed in a comment are taken as the time, labelled,
    // and wait for a team lead's decision like any other flagged entry.
    let derivedFromComment = false;
    let reading: Reading | undefined;
    let suggestedMinutes: number | undefined;
    if (parsed.status === 'blank') {
      const listed = readings[0]?.mode === 'ranges' && comments.some((c) => c.log.work.length > 0) ? readings[0] : undefined;
      if (listed && listed.minutes > 0 && (a.deriveFromComments || a.deriveFromInterval)) {
        reading = listed; derivedFromComment = true;
        parsed.status = 'ok'; parsed.minutes = listed.minutes; parsed.notes.push('Total time was empty: taken from the time ranges in the comment');
      } else if (a.deriveFromInterval && intervalMinutes !== null) {
        suggestedMinutes = [...readings].reverse().find((x) => x.mode === 'pauses')?.minutes ?? intervalMinutes;
      }
    }
    if (!reading && parsed.minutes !== null) reading = [...readings].sort((x, y) => Math.abs(x.minutes - (parsed.minutes as number)) - Math.abs(y.minutes - (parsed.minutes as number)))[0];
    let intervals: [number, number][] | undefined;
    // listed work spans replace Start→End as the verified time unless the plain Start→End agrees with the Total better
    if (reading && workDate && (reading.mode === 'pauses' || startAt === null || intervalMinutes === null || parsed.minutes === null
      || Math.abs(reading.minutes - parsed.minutes) <= Math.abs(intervalMinutes - parsed.minutes))) {
      intervals = reading.spans.map((x) => [zonedToUtc(workDate as string, x.start, tz), zonedToUtc(workDate as string, x.end, tz)]);
      if (intervals.length) { startAt = (intervals[0] as [number, number])[0]; endAt = (intervals[intervals.length - 1] as [number, number])[1]; }
    }
    const fromComment = derivedFromComment;
    const commentDetails = !reading ? {} : {
      commentMode: reading.mode, commentMinutes: reading.minutes, commentDiff: fromComment || parsed.minutes === null ? undefined : reading.minutes - parsed.minutes,
      commentRanges: reading.spans.map((x) => [x.start, x.end]), commentPauses: reading.pauses?.map((x) => [x.start, x.end]), commentGids: comments.map((c) => c.gid),
      derivedFromComment: derivedFromComment || undefined, dateFromComment: dateFromComment || undefined,
    };
    const discrepancyMinutes = intervalMinutes !== null && parsed.minutes !== null ? intervalMinutes - parsed.minutes : null;
    // Asana keeps no change record when the person who created or duplicated the task fills in its time (about a fifth
    // of the real week's time). The owner decided such values are accepted as typed: the task's completion dates the
    // work — that day when Start→End ends by the completion time (or there are no times), the working day before
    // when the times are later than the completion. Always labelled.
    let completion: 'same_day' | 'earlier_day' | 'no_times' | undefined;
    if (a.completedAt !== undefined && workDate) {
      if (startAt === null || endAt === null) completion = 'no_times';
      else if (endAt <= a.completedAt + 15 * 60000) completion = 'same_day';
      else {
        // the times end after the task was completed, so the work was done before that day and the task closed later
        completion = 'earlier_day';
        const day = previousWorkday(workDate); const shift = zonedToUtc(day, 0, tz) - zonedToUtc(workDate, 0, tz);
        workDate = day; dateSource = 'previous_workday_inferred'; dateInferred = true;
        startAt += shift; endAt += shift; if (intervals) intervals = intervals.map(([x, y]) => [x + shift, y + shift]);
      }
    }
    // the date on the task decides (see taskDay); the times keep their clock, moved to that day
    let evidenceDay: string | undefined;
    if (a.placeOnTaskDate && workDate && dueOn && taskDay(workDate) !== workDate) {
      const day = taskDay(workDate); const shift = zonedToUtc(day, 0, tz) - zonedToUtc(workDate, 0, tz);
      evidenceDay = workDate; workDate = day; dateSource = day === dueOn ? 'due_date' : 'start_date';
      if (startAt !== null) startAt += shift;
      if (endAt !== null) endAt += shift;
      if (intervals) intervals = intervals.map(([x, y]) => [x + shift, y + shift]);
      dateInferred = false; overnightDay = undefined; movedToStartDay = false; completion = undefined;
    }
    let reasonCode: ReasonCode = 'ok';
    let reasonDetail = completion === 'same_day' ? 'Counted for the task owner on the day the task was completed (Asana kept no record of when the value was typed; Start→End ends before the completion).'
      : completion === 'earlier_day' ? 'Counted for the task owner on the working day before the task was completed (Asana kept no record of when the value was typed; Start→End is later than the completion time, so the work was done earlier).'
        : completion === 'no_times' ? 'Counted for the task owner on the day the task was completed (Asana kept no record of when the value was typed, and there is no readable Start and End).'
          : dateSource === 'due_date' ? `Counted for the task owner on the task's due date: the date on the task decides${evidenceDay ? ` (the time was typed, or the task ticked, on ${evidenceDay})` : ''}.`
            : dateSource === 'start_date' ? `Counted for the task owner on the task's start date: the date on the task decides${evidenceDay ? ` (the time was typed on ${evidenceDay}, before the task's dates)` : ''}.`
            : 'Counted for the task owner on the day it was entered.';
    if (parsed.status === 'blank') { reasonCode = 'blank_total'; reasonDetail = `Total time (field ${a.fieldGid} in ${a.project.name}) is blank.`; }
    else if (parsed.status === 'invalid') { reasonCode = 'invalid_total'; reasonDetail = `Total time "${a.rawTotal}" could not be parsed (${parsed.notes.join('; ')}).`; }
    else if (!a.personGid) { reasonCode = 'no_attribution'; reasonDetail = 'The task has no assignee. Time is counted for the task owner only: assign the task in Asana and it will be counted.'; }
    else if (!workDate) {
      reasonCode = 'no_date';
      reasonDetail = 'Asana kept no record of when this value was typed and the task is still open. It is counted on the day the task is completed.';
    }
    else if (nativeCountableFor.has(a.personGid)) { reasonCode = 'superseded_by_native_entries'; reasonDetail = 'Native Asana time entries exist for this person on this task; the custom total is kept for reference and not double-counted.'; }
    else if (parsed.status === 'zero') { reasonCode = 'zero'; reasonDetail = 'Total time is a genuine zero.'; }
    const countable = reasonCode === 'ok' || reasonCode === 'zero';
    return {
      recordKey: a.key, kind: 'asana_custom', taskGid: task.gid, personGid: a.personGid, ownerGid, workDate,
      durationMinutes: parsed.minutes, rawTotal: a.rawTotal, rawStart: a.rawStart, rawEnd: a.rawEnd, // raw values exactly as typed, even when read swapped
      startAt: countable ? startAt : null, endAt: countable ? endAt : null, intervalMinutes, discrepancyMinutes,
      parseStatus: parsed.status, projectGid: a.project.gid, fieldGid: a.fieldGid,
      attributionSource: a.attributionSource, dateSource, countable, reasonCode, reasonDetail, isCurrent: a.isCurrent,
      details: { parseNotes: parsed.notes, intervalNotes, dateFromDue: dateSource === 'due_date' && evidenceDay ? true : undefined, evidenceDay, dateFromStartOn: dateSource === 'start_date' ? true : undefined, dateInferred: dateInferred || undefined, overnight: overnightDay ? true : undefined, closedLate: movedToStartDay || undefined, autoFix, suggestedMinutes, dateFromCompletion: completion ? true : undefined, completionDay: completion, swappedEndTotal: swapped || undefined, suspectSwap: suspectSwap || undefined,
        intervals: countable ? intervals : undefined, ...commentDetails, ...estimate, ...a.details },
    };
  };

  // ---- entries from the change history of the task's Total time fields.
  // Rules (decided with the owner, from how the team really uses Asana):
  //  * time on a task belongs to the task's assignee and to nobody else; whoever typed it (often a reviewer) is only
  //    recorded as "entered by". A task with no assignee is not counted until it is assigned.
  //  * a value is an entry on the day it was first written; later edits that day replace it
  //  * someone other than the assignee changing it on a later day is a correction of that entry, not new work
  //  * the assignee writing again on a later day, or anyone writing after the fields were cleared, is a new entry
  //    (tasks are reused), so earlier days keep their own numbers
  const fieldProject = new Map<string, { project: ProjectConfig; rank: number }>();
  total.candidates.forEach((c, rank) => { if (!fieldProject.has(c.fieldGid)) fieldProject.set(c.fieldGid, { project: c.project, rank }); });
  interface Entry { fieldGid: string; project: ProjectConfig; rank: number; date: string; /** the day the value was really typed, when the entry belongs to the evening before */ typedOn?: string; at: number; value: string; by: string | null; byName: string | null; correctedBy: string | null; conflict: boolean; reused: boolean }
  const kept: Entry[] = [];
  const history = ctx.stories.filter((s) => s.fieldGid && fieldProject.has(s.fieldGid)).sort((a, b) => a.createdAt - b.createdAt);
  const values = new Map<string, string | null>();
  const minutesOf = (v: string | null, p: ProjectConfig) => parseDuration(v, p.options.bareUnit ?? 'minutes').minutes;
  // A Total field holding a value that no story ever wrote (filled by the task's creator, or carried over by
  // "duplicate task") has held it all along.
  const timeFieldStories = (key: 'start_time' | 'end_time') => {
    const gids = new Set(applicable.map((p) => p.fieldMap[key]).filter(Boolean));
    return ctx.stories.filter((x) => x.fieldGid && gids.has(x.fieldGid) && !isBlank(x.newValue)).sort((a, b) => b.createdAt - a.createdAt);
  };
  // The Start / End as it stood at the end of that day: the last thing written to the field that day. A value typed
  // and emptied again the same day (a copy for tomorrow filled in by mistake) was withdrawn and is not that day's time.
  const lastOnDay = (key: 'start_time' | 'end_time', date: string): string | null => {
    const gids = new Set(applicable.map((p) => p.fieldMap[key]).filter(Boolean));
    const last = ctx.stories.filter((x) => x.fieldGid && gids.has(x.fieldGid) && localDateOf(x.createdAt, tz) === date).sort((a, b) => b.createdAt - a.createdAt)[0];
    return last && !isBlank(last.newValue) ? last.newValue : null;
  };
  // Typed just after midnight for the evening before ("8:35 PM" entered when the work began, End and Total at
  // 12:06 AM): the Start time was entered the day before, within a day of the Total, and read on the Total's own day
  // the work would still lie ahead. Such a value belongs to the day its Start time was entered.
  const eveningBefore = (at: number, typedOn: string): string | null => {
    if (lastOnDay('start_time', typedOn) !== null) return null;
    const s0 = timeFieldStories('start_time').find((x) => x.createdAt <= at);
    if (!s0 || at - s0.createdAt > 24 * 3600000) return null;
    const day = localDateOf(s0.createdAt, tz); const clock = parseFieldClock(s0.newValue, tz);
    if (day >= typedOn || clock.status !== 'ok' || clock.value.date) return null;
    return zonedToUtc(typedOn, clock.value.minutes, clock.value.zone ?? tz) > at ? day : null;
  };
  const storied = new Set(history.map((s) => s.fieldGid as string));
  const storyless = total.candidates.filter((c) => !storied.has(c.fieldGid) && !isBlank(c.raw));
  let open: Entry | null = null;
  for (const s of history) {
    const fieldGid = s.fieldGid as string;
    const fp = fieldProject.get(fieldGid) as { project: ProjectConfig; rank: number };
    values.set(fieldGid, s.newValue);
    if (isBlank(s.newValue)) {
      if ([...values.values()].every((v) => isBlank(v))) {
        // cleared the same day it was written: the entry was withdrawn; cleared on a later day: the task is being reused
        if (open && open.date === localDateOf(s.createdAt, tz)) kept.splice(kept.indexOf(open), 1);
        open = null;
      }
      continue;
    }
    const typedOn = localDateOf(s.createdAt, tz);
    const date = eveningBefore(s.createdAt, typedOn) ?? typedOn;
    // The same value written into the task's other Total field on a later day (the brand project's field filled in
    // from the team board's, or the other way round) is a copy, not new work: it makes no entry and moves none.
    const copyOf = minutesOf(s.newValue, fp.project);
    const sameElsewhere = copyOf !== null && (open && open.date !== typedOn
      ? [...values.entries()].some(([g, v]) => g !== fieldGid && !isBlank(v) && minutesOf(v, (fieldProject.get(g) as { project: ProjectConfig }).project) === copyOf)
      : !open && storyless.some((c) => c.fieldGid !== fieldGid && minutesOf(c.raw, c.project) === copyOf));
    const byOwner = !ownerGid || s.createdByGid === ownerGid;
    // (someone else rewriting it on a later day stays what it was: a correction of the entry, see below)
    if (sameElsewhere && (!open || byOwner)) continue;
    const differs = (e: Entry) => [...values.entries()].some(([g, v]) => g !== fieldGid && !isBlank(v) && minutesOf(v, (fieldProject.get(g) as { project: ProjectConfig }).project) !== minutesOf(s.newValue, fp.project)) || e.conflict;
    if (open && (open.date === date || !byOwner)) {
      // same-day edit, or a later correction by someone else: the entry keeps its day, the latest value stands
      // an edit typed on a later calendar day by someone else is a correction, also when it falls back on the entry's day
      const sameDay = open.date === typedOn;
      const corrected: string | null = !sameDay && !byOwner ? s.createdByName ?? s.createdByGid : open.correctedBy;
      Object.assign(open, { fieldGid, project: fp.project, rank: fp.rank, value: s.newValue as string, at: s.createdAt, correctedBy: corrected, conflict: differs(open) });
      if (sameDay || byOwner) { open.by = s.createdByGid; open.byName = s.createdByName; }
    } else {
      const next: Entry = { fieldGid, project: fp.project, rank: fp.rank, date, typedOn: date !== typedOn ? typedOn : undefined, at: s.createdAt, value: s.newValue as string, by: s.createdByGid, byName: s.createdByName, correctedBy: null, conflict: false, reused: !!open };
      next.conflict = open ? false : differs(next);
      kept.push(next);
      open = next;
    }
  }

  if (!kept.length && isBlank(total.chosen.raw)) {
    // Total time never filled, but Start and End were typed on a day: one row for that day, so the missing Total shows
    // up where the work was (it is not counted — see makeRow)
    const ends = timeFieldStories('end_time');
    const fieldDays = new Set([...new Set(ends.map((x) => localDateOf(x.createdAt, tz)))].filter((d) => lastOnDay('start_time', d) !== null && lastOnDay('end_time', d) !== null));
    // ... or the assignee logged from–to ranges in a comment that day
    const logs = ranged.filter((c) => !!ownerGid && c.createdByGid === ownerGid);
    // a day is created by Start+End, or by listed spans of work; pauses and stop/back notes alone never create time
    let days = [...new Set([...fieldDays, ...logs.filter((c) => c.log.work.length > 0).map((c) => c.date)])].sort();
    // a one-day task is all on its due date: one row, with every day's logs
    const oneDay = !!dueOn && !startOn;
    if (oneDay) days = days.slice(-1);
    days.forEach((date, idx) => {
      const endStory = fieldDays.has(date) ? ends.find((x) => localDateOf(x.createdAt, tz) === date) as FieldStory : null;
      const dayLogs = logs.filter((c) => oneDay || c.date === date);
      const by = endStory ? { gid: endStory.createdByGid, name: endStory.createdByName, at: endStory.createdAt } : { gid: (dayLogs[0] as RangedComment).createdByGid, name: (dayLogs[0] as RangedComment).createdByName, at: (dayLogs[dayLogs.length - 1] as RangedComment).createdAt };
      rows.push(makeRow({
        key: `custom:${task.gid}:${date}`, project: total.chosen?.project as ProjectConfig, fieldGid: total.chosen?.fieldGid as string, rawTotal: total.chosen?.raw ?? null,
        rawStart: endStory ? lastOnDay('start_time', date) : null, rawEnd: endStory?.newValue ?? null, personGid: ownerGid, attributionSource: ownerGid ? 'task_owner' : null,
        workDate: date, dateSource: 'field_change_story', isCurrent: idx === days.length - 1, enteredAt: endStory?.createdAt, deriveFromInterval: !!endStory,
        // the date on the task decides; days of a several-day task before it was planned keep their own day
        comments: dayLogs, deriveFromComments: true, placeOnTaskDate: oneDay || idx === days.length - 1,
        details: { candidates: candidateDetails, enteredByGid: by.gid, enteredByName: by.name, enteredByOther: !!ownerGid && by.gid !== ownerGid ? true : undefined, storyAt: new Date(by.at).toISOString() },
      }));
    });
    if (rows.some((r) => r.kind === 'asana_custom')) return rows;
  }

  if (kept.length) {
    // Comments belong to the entry of the day they are about. An entry with none of its own takes the comments
    // written since the previous entry (within 4 days): the Total was typed late and they say when the work was done.
    const mine = ranged.filter((c) => !!ownerGid && c.createdByGid === ownerGid);
    const sameDay = kept.map((e) => mine.filter((c) => c.date === e.date));
    const entryDates = new Set(kept.map((e) => e.date));
    // A task running over several days: days inside start → due on which the assignee's comments log work and no Total
    // was typed. The next Total typed covers them and stays the counted value: each such day gets its logged minutes out
    // of it, in order, and what is left stays on the Total's own day. When no Total follows, each such day is counted
    // from its comment alone, flagged for a lead like any comment log.
    const logDays = startOn ? [...new Set(mine.filter((c) => c.log.work.length > 0 && !entryDates.has(c.date) && c.date >= (startOn as string) && c.date <= (dueOn as string)).map((c) => c.date))].sort() : [];
    const logged = (date: string) => mergeRanges(mine.filter((c) => c.date === date).flatMap((c) => c.log.work)).reduce((n, x) => n + x.end - x.start, 0);
    const covers = new Map<number, string[]>();
    const alone: string[] = [];
    for (const d of logDays) {
      const idx = kept.findIndex((e) => e.date > d);
      const prev = idx > 0 ? (kept[idx - 1] as Entry).date : '';
      if (idx >= 0 && d > prev) covers.set(idx, [...(covers.get(idx) ?? []), d]); else alone.push(d);
    }
    const splitRows: TimeRecordRow[] = [];
    kept.forEach((e, idx) => {
      const isCurrent = idx === kept.length - 1;
      let comments = sameDay[idx] as RangedComment[];
      let commentDate: string | undefined;
      let minutesOverride: number | undefined;
      let splitNote: string | undefined;
      const covered = covers.get(idx) ?? [];
      if (covered.length) {
        const total = minutesOf(e.value, e.project);
        if (total !== null) {
          let left = total;
          for (const d of covered) {
            const part = Math.min(logged(d), left); left -= part;
            if (part <= 0) continue;
            splitRows.push(makeRow({
              key: `custom:${task.gid}:${d}`, project: e.project, fieldGid: e.fieldGid, rawTotal: e.value, rawStart: null, rawEnd: null, personGid: ownerGid, attributionSource: ownerGid ? 'task_owner' : null,
              workDate: d, dateSource: 'comment_time_ranges', isCurrent: false, comments: mine.filter((c) => c.date === d), minutesOverride: part,
              splitNote: `Part of the Total typed on ${e.date} ("${e.value}"): the minutes the comment logs on this day`,
              details: { splitFromDay: e.date, enteredByGid: e.by, enteredByName: e.byName, storyAt: new Date(e.at).toISOString() },
            }));
          }
          minutesOverride = left;
          splitNote = `The Total "${e.value}" less ${total - left} min the comments log on ${covered.join(', ')}`;
        } else alone.push(...covered);
      } else if (!comments.length && !startOn) {
        const prev = kept[idx - 1]?.date ?? '';
        const earlier = mine.filter((c) => c.log.work.length > 0 && c.date < e.date && c.date > prev && c.date >= addDays(e.date, -4) && !entryDates.has(c.date));
        if (new Set(earlier.map((c) => c.date)).size === 1) { comments = earlier; commentDate = (earlier[0] as RangedComment).date; }
      }
      // Start/End as they stood on that day; the newest entry may also use the task's current values
      const startThatDay = lastOnDay('start_time', e.date);
      const rawStart = startThatDay ?? (isCurrent ? startNow?.raw ?? null : null);
      // the day this entry's work is known to have started: its Start time was typed since the task's previous entry, or —
      // for a Start no story ever wrote — the task was created with it
      const startTyped = timeFieldStories('start_time').find((x) => x.createdAt <= e.at && x.createdAt > (kept[idx - 1]?.at ?? -Infinity));
      const startedDay = startTyped ? localDateOf(startTyped.createdAt, tz) : idx === 0 && !timeFieldStories('start_time').length && task.created_at ? localDateOf(Date.parse(task.created_at), tz) : undefined;
      // an entry of the evening before: its End was typed after midnight, with the Total
      const rawEnd = (e.typedOn ? lastOnDay('end_time', e.typedOn) : null) ?? lastOnDay('end_time', e.date) ?? (isCurrent ? endNow?.raw ?? null : null);
      const personGid = ownerGid;
      if (minutesOverride === 0 && !comments.length) return; // the whole Total was the work of the days its comments name
      rows.push(makeRow({
        key: `custom:${task.gid}:${e.date}`, project: e.project, fieldGid: e.fieldGid, rawTotal: e.value, rawStart, rawEnd,
        personGid, attributionSource: ownerGid ? 'task_owner' : null, workDate: e.date, dateSource: e.typedOn ? 'start_story_day' : 'field_change_story', isCurrent,
        // a Start time left over from another day says nothing about when this entry's work happened
        enteredAt: startThatDay ? e.at : undefined, typedAt: e.at, startedDay, endDay: e.typedOn && lastOnDay('end_time', e.typedOn) !== null ? e.typedOn : undefined, comments, commentDate,
        // The owner's rule: the date on the task decides (see taskDay). Only the task's current entry: an earlier use of a
        // reused task keeps its own day.
        placeOnTaskDate: isCurrent, minutesOverride, splitNote,
        details: {
          dateFromStart: e.typedOn ? true : undefined,
          fellBackFromProject: e.rank > 0 ? total.candidates[0]?.project.gid : undefined, fieldConflict: e.conflict || (isCurrent && total.conflict),
          candidates: isCurrent ? candidateDetails : undefined, enteredByGid: e.by, enteredByName: e.byName, enteredByOther: !!ownerGid && !!e.by && e.by !== ownerGid ? true : undefined,
          correctedBy: e.correctedBy ?? undefined, storyAt: new Date(e.at).toISOString(), entriesOnTask: kept.length, possibleCorrection: e.reused || undefined,
        },
      }));
    });
    rows.push(...splitRows);
    // days of a several-day task logged only in comments, with no Total that covers them: counted from the comment
    for (const d of [...new Set(alone)].sort()) {
      const dayLogs = mine.filter((c) => c.date === d);
      const first = dayLogs[0] as RangedComment;
      rows.push(makeRow({
        key: `custom:${task.gid}:${d}`, project: total.chosen?.project as ProjectConfig, fieldGid: total.chosen?.fieldGid as string, rawTotal: null, rawStart: null, rawEnd: null,
        personGid: ownerGid, attributionSource: ownerGid ? 'task_owner' : null, workDate: d, dateSource: 'comment_time_ranges', isCurrent: false, comments: dayLogs, deriveFromComments: true,
        details: { enteredByGid: first.createdByGid, enteredByName: first.createdByName, storyAt: new Date(first.createdAt).toISOString() },
      }));
    }
    rows.sort((x, y) => (x.workDate ?? '').localeCompare(y.workDate ?? ''));
    // One entry per task per day. An entry can be placed on a day that already has one — a value emptied and typed again
    // the next morning lands back on the day of the work, or the current entry is placed on the due date. The newest one
    // stands; the earlier is the same work.
    const newest = new Map<string, TimeRecordRow>();
    for (const r of rows) {
      if (r.kind !== 'asana_custom' || !r.workDate) continue;
      const had = newest.get(r.workDate);
      const at = (x: TimeRecordRow) => (x.isCurrent ? Infinity : Date.parse(String(x.details.storyAt ?? 0)) || 0);
      if (!had || at(r) >= at(had)) newest.set(r.workDate, r);
    }
    return rows.filter((r) => r.kind !== 'asana_custom' || !r.workDate || newest.get(r.workDate) === r);
  }

  // ---- no change history for the mapped fields: the current value only. Either blank, or a value Asana has no
  // record of anyone typing — it logs nothing when the task's creator fills the field, and nothing for values carried
  // over by "duplicate task". The assignee is known; the day comes from the completion (see makeRow).
  const project = total.chosen.project;
  const personGid: string | null = ownerGid;
  const attributionSource: string | null = ownerGid ? 'task_owner' : null;
  let workDate: string | null = null;
  let dateSource: string | null = null;
  if (project.options.dateFallback === 'completed_at' && task.completed_at) { workDate = localDateOf(Date.parse(task.completed_at), tz); dateSource = 'completed_at_fallback'; }
  else if (project.options.dateFallback === 'due_on' && task.due_on) { workDate = task.due_on; dateSource = 'due_on_fallback'; }
  const completedMs = task.completed && task.completed_at ? Date.parse(task.completed_at) : null;
  let completedAt: number | undefined;
  if (!workDate && completedMs !== null && ownerGid && !isBlank(total.chosen.raw)) {
    // dated by the completion, then put on the day the task's dates give (its due date for a one-day task)
    workDate = localDateOf(completedMs, tz); dateSource = 'completed_day'; completedAt = completedMs;
  }
  rows.push(makeRow({
    key: `custom:${task.gid}`, project, fieldGid: total.chosen.fieldGid, rawTotal: total.chosen.raw, rawStart: startNow?.raw ?? null, rawEnd: endNow?.raw ?? null,
    personGid, attributionSource, workDate, dateSource, isCurrent: true, completedAt, placeOnTaskDate: dateSource === 'completed_day',
    details: { fellBackFromProject: total.fellBack ? total.candidates[0]?.project.gid : undefined, fieldConflict: total.conflict, candidates: candidateDetails, enteredByName: null, storyAt: null },
  }));
  return rows;
}

export interface FieldVerification { key: FieldKey; gid: string | undefined; found: boolean; name: string | null; type: string | null; ok: boolean; note: string }

const EXPECTED_TYPES: Record<FieldKey, string[]> = {
  total_time: ['text'], estimated_time: ['text'], estimated_dropdown: ['enum', 'multi_enum'], start_time: ['text', 'date'], end_time: ['text', 'date'], importance: ['enum', 'multi_enum', 'text'], status: ['enum', 'multi_enum', 'text'],
};

export function verifyProjectFields(
  fieldMap: FieldMap,
  settings: { custom_field?: { gid: string; name?: string; type?: string; resource_subtype?: string } }[],
): FieldVerification[] {
  return FIELD_KEYS.map((key) => {
    const gid = fieldMap[key];
    const cf = settings.find((s) => s.custom_field?.gid === gid)?.custom_field;
    // the estimate dropdown is only a fallback for an empty text estimate: a project without it is fine
    if (key === 'estimated_dropdown' && (!gid || !cf)) return { key, gid, found: false, name: null, type: null, ok: true, note: 'optional: not used by this project' };
    if (!gid) return { key, gid, found: false, name: null, type: null, ok: false, note: 'not mapped' };
    if (!cf) return { key, gid, found: false, name: null, type: null, ok: false, note: 'field is not attached to this project' };
    const type = cf.resource_subtype ?? cf.type ?? null;
    const ok = type !== null && (EXPECTED_TYPES[key] ?? []).includes(type);
    return { key, gid, found: true, name: cf.name ?? null, type, ok, note: ok ? 'ok' : `unexpected type ${type}` };
  });
}
