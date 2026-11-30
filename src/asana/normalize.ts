import { parseDuration, type DurationResult } from '../lib/duration.js';
import { parseTimeOfDay, zonedToUtc, localDateOf, addDays, weekdayOf } from '../lib/time.js';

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
  due_on?: string | null;
  parent?: { gid: string; name?: string } | null;
  permalink_url?: string | null;
  modified_at?: string | null;
  memberships?: { project?: { gid: string; name?: string } | null }[];
  custom_fields?: AsanaCustomField[];
}

export type FieldKey = 'total_time' | 'estimated_time' | 'start_time' | 'end_time' | 'importance' | 'status';
export const FIELD_KEYS: FieldKey[] = ['total_time', 'estimated_time', 'start_time', 'end_time', 'importance', 'status'];
export type FieldMap = Partial<Record<FieldKey, string>>;

export interface Requirements { total_time: boolean; description: boolean; start_end: boolean; date: boolean }
export const DEFAULT_REQUIREMENTS: Requirements = { total_time: true, description: true, start_end: false, date: true };

export interface ProjectOptions { attributionFallback: 'none' | 'assignee'; dateFallback: 'none' | 'completed_at' | 'due_on'; bareUnit?: 'auto' | 'minutes' | 'hours' }
// Real Yammak/Data Tasks entries use bare numbers like "10" or "15" next to "10m": they mean minutes.
export const DEFAULT_OPTIONS: ProjectOptions = { attributionFallback: 'none', dateFallback: 'none', bareUnit: 'minutes' };

export interface ProjectConfig {
  gid: string;
  name: string;
  enabled: boolean;
  priority: number;
  teamSlug: string | null;
  fieldMap: FieldMap;
  requirements: Requirements;
  options: ProjectOptions;
}

export interface FieldStory { gid: string; fieldGid: string | null; createdByGid: string | null; createdByName: string | null; createdAt: number; newValue: string | null }
export interface NativeEntry { gid: string; durationMinutes: number | null; enteredOn: string | null; createdByGid: string | null; attributableToGid: string | null }

export type ReasonCode =
  | 'ok'
  | 'zero'
  | 'blank_total'
  | 'invalid_total'
  | 'no_attribution'
  | 'no_date'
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
  timezone: string;
  /** 0 = Sunday ... 6 = Saturday; used to place late-logged work on the previous working day. */
  workdays?: number[];
}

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
  const candidateDetails = total.candidates.map((c) => ({ project: c.project.gid, projectName: c.project.name, fieldGid: c.fieldGid, raw: c.raw, present: c.present }));

  const makeRow = (a: {
    key: string; project: ProjectConfig; fieldGid: string; rawTotal: string | null; rawStart: string | null; rawEnd: string | null;
    personGid: string | null; attributionSource: string | null; workDate: string | null; dateSource: string | null; isCurrent: boolean; details: Record<string, unknown>;
    /** When the value was last typed that day; only set when the Start time was also typed that same day. */
    enteredAt?: number;
    /** Total time is empty but Start and End were filled that day: use their difference. */
    deriveFromInterval?: boolean;
  }): TimeRecordRow => {
    const parsed = parseDuration(a.rawTotal, a.project.options.bareUnit ?? 'minutes');
    const startParsed = parseTimeOfDay(a.rawStart, tz);
    const endParsed = parseTimeOfDay(a.rawEnd, tz);
    let workDate = a.workDate; let dateSource = a.dateSource;
    if (startParsed.status === 'ok' && startParsed.value.date) { workDate = startParsed.value.date; dateSource = 'start_time_field'; }
    let startAt: number | null = null; let endAt: number | null = null; let intervalMinutes: number | null = null;
    const intervalNotes: string[] = [];
    let dateInferred = false;
    // Logged before its own start time (e.g. typed at 10:39 for "3:45 pm - 7:20 pm"): the work was done on an
    // earlier day and logged late. It is placed on the previous working day and labelled as inferred.
    if (a.enteredAt && workDate && dateSource === 'field_change_story' && startParsed.status === 'ok' && !startParsed.value.date
      && zonedToUtc(workDate, startParsed.value.minutes, tz) > a.enteredAt) {
      const days = ctx.workdays ?? [0, 1, 2, 3, 4];
      let d = addDays(workDate, -1);
      for (let i = 0; i < 7 && !days.includes(weekdayOf(d)); i++) d = addDays(d, -1);
      workDate = d; dateSource = 'previous_workday_inferred'; dateInferred = true;
    }
    let autoFix: string | undefined;
    if (startParsed.status === 'ok' && endParsed.status === 'ok') {
      if (!workDate) intervalNotes.push('start/end are time-only and no date could be established');
      else {
        const sd = startParsed.value.date ?? workDate; const ed = endParsed.value.date ?? workDate;
        const sm = startParsed.value.minutes; const em = endParsed.value.minutes;
        const mk = (a1: number, b1: number) => ({ s: zonedToUtc(sd, a1, tz), e: zonedToUtc(ed, b1, tz) });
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
          const ok = flips.filter(([, c]) => c.e > c.s && len(c) <= 16 * 60);
          const near = (c: { s: number; e: number }) => (parsed.minutes === null ? 0 : Math.abs(len(c) - parsed.minutes));
          if (iv.e <= iv.s && ok.length) { const best = [...ok].sort((x, y) => near(x[1]) - near(y[1]))[0] as [string, { s: number; e: number }]; iv = best[1]; autoFix = best[0]; }
          else if (iv.e > iv.s && parsed.minutes !== null && len(iv) - parsed.minutes >= 660) {
            const best = ok.find(([, c]) => Math.abs(len(c) - (parsed.minutes as number)) <= 30);
            if (best) { iv = best[1]; autoFix = best[0]; }
          }
        }
        if (iv.e <= iv.s) intervalNotes.push('end time is not after start time');
        else { startAt = iv.s; endAt = iv.e; intervalMinutes = len(iv); }
      }
    } else {
      if (startParsed.status === 'invalid') intervalNotes.push(`start time "${a.rawStart}" could not be read`);
      if (endParsed.status === 'invalid') intervalNotes.push(`end time "${a.rawEnd}" could not be read`);
      if (startParsed.status === 'blank' || endParsed.status === 'blank') intervalNotes.push('start or end time is blank');
    }
    if (autoFix) intervalNotes.push(`${autoFix} (auto-corrected)`);
    // Recurring slip: Start and End filled, Total time forgotten -> the span is the duration.
    const derived = a.deriveFromInterval && parsed.status === 'blank' && intervalMinutes !== null;
    if (derived) { parsed.status = intervalMinutes === 0 ? 'zero' : 'ok'; parsed.minutes = intervalMinutes; parsed.notes.push('Total time was empty: taken from Start to End'); }
    const discrepancyMinutes = intervalMinutes !== null && parsed.minutes !== null ? intervalMinutes - parsed.minutes : null;
    let reasonCode: ReasonCode = 'ok';
    let reasonDetail = 'Counted for the task owner on the day it was entered.';
    if (parsed.status === 'blank') { reasonCode = 'blank_total'; reasonDetail = `Total time (field ${a.fieldGid} in ${a.project.name}) is blank.`; }
    else if (parsed.status === 'invalid') { reasonCode = 'invalid_total'; reasonDetail = `Total time "${a.rawTotal}" could not be parsed (${parsed.notes.join('; ')}).`; }
    else if (!a.personGid) { reasonCode = 'no_attribution'; reasonDetail = 'The task has no assignee and nobody is recorded entering this time.'; }
    else if (!workDate) { reasonCode = 'no_date'; reasonDetail = 'No record of this value being entered (usually copied when the task was duplicated), so no work day can be established.'; }
    else if (nativeCountableFor.has(a.personGid)) { reasonCode = 'superseded_by_native_entries'; reasonDetail = 'Native Asana time entries exist for this person on this task; the custom total is kept for reference and not double-counted.'; }
    else if (parsed.status === 'zero') { reasonCode = 'zero'; reasonDetail = 'Total time is a genuine zero.'; }
    const countable = reasonCode === 'ok' || reasonCode === 'zero';
    return {
      recordKey: a.key, kind: 'asana_custom', taskGid: task.gid, personGid: a.personGid, ownerGid, workDate,
      durationMinutes: parsed.minutes, rawTotal: a.rawTotal, rawStart: a.rawStart, rawEnd: a.rawEnd,
      startAt: countable ? startAt : null, endAt: countable ? endAt : null, intervalMinutes, discrepancyMinutes,
      parseStatus: parsed.status, projectGid: a.project.gid, fieldGid: a.fieldGid,
      attributionSource: a.attributionSource, dateSource, countable, reasonCode, reasonDetail, isCurrent: a.isCurrent,
      details: { parseNotes: parsed.notes, intervalNotes, dateInferred: dateInferred || undefined, autoFix, derivedFromInterval: derived || undefined, ...a.details },
    };
  };

  // ---- entries from the change history of the task's Total time fields.
  // Rules (decided with the owner, from how the team really uses Asana):
  //  * time on a task belongs to the task's assignee; whoever typed it is recorded as "entered by"
  //  * a value is an entry on the day it was first written; later edits that day replace it
  //  * someone other than the assignee changing it on a later day is a correction of that entry, not new work
  //  * the assignee writing again on a later day, or anyone writing after the fields were cleared, is a new entry
  //    (tasks are reused), so earlier days keep their own numbers
  const fieldProject = new Map<string, { project: ProjectConfig; rank: number }>();
  total.candidates.forEach((c, rank) => { if (!fieldProject.has(c.fieldGid)) fieldProject.set(c.fieldGid, { project: c.project, rank }); });
  interface Entry { fieldGid: string; project: ProjectConfig; rank: number; date: string; at: number; value: string; by: string | null; byName: string | null; correctedBy: string | null; conflict: boolean; reused: boolean }
  const kept: Entry[] = [];
  const history = ctx.stories.filter((s) => s.fieldGid && fieldProject.has(s.fieldGid)).sort((a, b) => a.createdAt - b.createdAt);
  const values = new Map<string, string | null>();
  const minutesOf = (v: string | null, p: ProjectConfig) => parseDuration(v, p.options.bareUnit ?? 'minutes').minutes;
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
    const date = localDateOf(s.createdAt, tz);
    const byOwner = !ownerGid || s.createdByGid === ownerGid;
    const differs = (e: Entry) => [...values.entries()].some(([g, v]) => g !== fieldGid && !isBlank(v) && minutesOf(v, (fieldProject.get(g) as { project: ProjectConfig }).project) !== minutesOf(s.newValue, fp.project)) || e.conflict;
    if (open && (open.date === date || !byOwner)) {
      // same-day edit, or a later correction by someone else: the entry keeps its day, the latest value stands
      const corrected: string | null = open.date !== date ? s.createdByName ?? s.createdByGid : open.correctedBy;
      Object.assign(open, { fieldGid, project: fp.project, rank: fp.rank, value: s.newValue as string, at: s.createdAt, correctedBy: corrected, conflict: differs(open) });
      if (open.date === date) { open.by = s.createdByGid; open.byName = s.createdByName; }
    } else {
      const next: Entry = { fieldGid, project: fp.project, rank: fp.rank, date, at: s.createdAt, value: s.newValue as string, by: s.createdByGid, byName: s.createdByName, correctedBy: null, conflict: false, reused: !!open };
      next.conflict = open ? false : differs(next);
      kept.push(next);
      open = next;
    }
  }

  const timeFieldStories = (key: 'start_time' | 'end_time') => {
    const gids = new Set(applicable.map((p) => p.fieldMap[key]).filter(Boolean));
    return ctx.stories.filter((x) => x.fieldGid && gids.has(x.fieldGid) && !isBlank(x.newValue)).sort((a, b) => b.createdAt - a.createdAt);
  };
  const lastOnDay = (key: 'start_time' | 'end_time', date: string): string | null => timeFieldStories(key).find((x) => localDateOf(x.createdAt, tz) === date)?.newValue ?? null;

  if (!kept.length && isBlank(total.chosen.raw)) {
    // Total time never filled, but Start and End were typed on the same day: one derived entry per such day
    const ends = timeFieldStories('end_time');
    const days = [...new Set(ends.map((x) => localDateOf(x.createdAt, tz)))].filter((d) => lastOnDay('start_time', d) !== null).sort();
    days.forEach((date, idx) => {
      const endStory = ends.find((x) => localDateOf(x.createdAt, tz) === date) as FieldStory;
      rows.push(makeRow({
        key: `custom:${task.gid}:${date}`, project: total.chosen?.project as ProjectConfig, fieldGid: total.chosen?.fieldGid as string, rawTotal: total.chosen?.raw ?? null,
        rawStart: lastOnDay('start_time', date), rawEnd: endStory.newValue, personGid: ownerGid ?? endStory.createdByGid, attributionSource: ownerGid ? 'task_owner' : 'entered_by_no_owner',
        workDate: date, dateSource: 'field_change_story', isCurrent: idx === days.length - 1, enteredAt: endStory.createdAt, deriveFromInterval: true,
        details: { candidates: candidateDetails, enteredByGid: endStory.createdByGid, enteredByName: endStory.createdByName, enteredByOther: !!ownerGid && endStory.createdByGid !== ownerGid ? true : undefined, storyAt: new Date(endStory.createdAt).toISOString() },
      }));
    });
    if (rows.some((r) => r.kind === 'asana_custom')) return rows;
  }

  if (kept.length) {
    kept.forEach((e, idx) => {
      const isCurrent = idx === kept.length - 1;
      // Start/End as they stood on that day; the newest entry may also use the task's current values
      const startThatDay = lastOnDay('start_time', e.date);
      const rawStart = startThatDay ?? (isCurrent ? startNow?.raw ?? null : null);
      const rawEnd = lastOnDay('end_time', e.date) ?? (isCurrent ? endNow?.raw ?? null : null);
      const personGid = ownerGid ?? e.by;
      rows.push(makeRow({
        key: `custom:${task.gid}:${e.date}`, project: e.project, fieldGid: e.fieldGid, rawTotal: e.value, rawStart, rawEnd,
        personGid, attributionSource: ownerGid ? 'task_owner' : e.by ? 'entered_by_no_owner' : null, workDate: e.date, dateSource: 'field_change_story', isCurrent,
        // a Start time left over from another day says nothing about when this entry's work happened
        enteredAt: startThatDay ? e.at : undefined,
        details: {
          fellBackFromProject: e.rank > 0 ? total.candidates[0]?.project.gid : undefined, fieldConflict: e.conflict || (isCurrent && total.conflict),
          candidates: isCurrent ? candidateDetails : undefined, enteredByGid: e.by, enteredByName: e.byName, enteredByOther: !!ownerGid && !!e.by && e.by !== ownerGid ? true : undefined,
          correctedBy: e.correctedBy ?? undefined, storyAt: new Date(e.at).toISOString(), entriesOnTask: kept.length, possibleCorrection: e.reused || undefined,
        },
      }));
    });
    return rows;
  }

  // ---- no change history for the mapped fields: the current value only (blank, or a value nobody is recorded entering,
  // typically copied when the task was duplicated). The assignee is known, but no day can be established.
  const project = total.chosen.project;
  const personGid: string | null = ownerGid;
  const attributionSource: string | null = ownerGid ? 'task_owner' : null;
  let workDate: string | null = null;
  let dateSource: string | null = null;
  if (project.options.dateFallback === 'completed_at' && task.completed_at) { workDate = localDateOf(Date.parse(task.completed_at), tz); dateSource = 'completed_at_fallback'; }
  else if (project.options.dateFallback === 'due_on' && task.due_on) { workDate = task.due_on; dateSource = 'due_on_fallback'; }
  rows.push(makeRow({
    key: `custom:${task.gid}`, project, fieldGid: total.chosen.fieldGid, rawTotal: total.chosen.raw, rawStart: startNow?.raw ?? null, rawEnd: endNow?.raw ?? null,
    personGid, attributionSource, workDate, dateSource, isCurrent: true,
    details: { fellBackFromProject: total.fellBack ? total.candidates[0]?.project.gid : undefined, fieldConflict: total.conflict, candidates: candidateDetails, enteredByName: null, storyAt: null },
  }));
  return rows;
}

export interface FieldVerification { key: FieldKey; gid: string | undefined; found: boolean; name: string | null; type: string | null; ok: boolean; note: string }

const EXPECTED_TYPES: Record<FieldKey, string[]> = {
  total_time: ['text'], estimated_time: ['text'], start_time: ['text', 'date'], end_time: ['text', 'date'], importance: ['enum', 'multi_enum', 'text'], status: ['enum', 'multi_enum', 'text'],
};

export function verifyProjectFields(
  fieldMap: FieldMap,
  settings: { custom_field?: { gid: string; name?: string; type?: string; resource_subtype?: string } }[],
): FieldVerification[] {
  return FIELD_KEYS.map((key) => {
    const gid = fieldMap[key];
    const cf = settings.find((s) => s.custom_field?.gid === gid)?.custom_field;
    if (!gid) return { key, gid, found: false, name: null, type: null, ok: false, note: 'not mapped' };
    if (!cf) return { key, gid, found: false, name: null, type: null, ok: false, note: 'field is not attached to this project' };
    const type = cf.resource_subtype ?? cf.type ?? null;
    const ok = type !== null && (EXPECTED_TYPES[key] ?? []).includes(type);
    return { key, gid, found: true, name: cf.name ?? null, type, ok, note: ok ? 'ok' : `unexpected type ${type}` };
  });
}
