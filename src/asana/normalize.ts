import { parseDuration, type DurationResult } from '../lib/duration.js';
import { parseTimeOfDay, zonedToUtc, localDateOf } from '../lib/time.js';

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
      dateSource: e.enteredOn ? 'native_entered_on' : null, countable, reasonCode, reasonDetail, details: { entryGid: e.gid },
    });
  }

  // ---- custom "Total time" field, resolved per applicable project membership
  const total = resolveMappedField(task, applicable, 'total_time');
  if (!total.chosen) return rows;
  const project = total.chosen.project;
  const parsed = parseDuration(total.chosen.raw, project.options.bareUnit ?? 'minutes');
  const start = resolveMappedField(task, applicable, 'start_time').chosen;
  const end = resolveMappedField(task, applicable, 'end_time').chosen;
  const tz = ctx.timezone;

  // Attribution + date: the latest Asana story that changed this exact field ("entered by").
  const fieldStories = ctx.stories
    .filter((s) => s.fieldGid === total.chosen?.fieldGid)
    .sort((a, b) => b.createdAt - a.createdAt);
  const story = fieldStories[0];

  let personGid: string | null = story?.createdByGid ?? null;
  let attributionSource: string | null = personGid ? 'field_change_story' : null;
  if (!personGid && project.options.attributionFallback === 'assignee' && ownerGid) {
    personGid = ownerGid; attributionSource = 'assignee_fallback';
  }

  const startParsed = parseTimeOfDay(start?.raw, tz);
  const endParsed = parseTimeOfDay(end?.raw, tz);
  let workDate: string | null = null;
  let dateSource: string | null = null;
  if (startParsed.status === 'ok' && startParsed.value.date) { workDate = startParsed.value.date; dateSource = 'start_time_field'; }
  else if (story) { workDate = localDateOf(story.createdAt, tz); dateSource = 'field_change_story'; }
  else if (project.options.dateFallback === 'completed_at' && task.completed_at) { workDate = localDateOf(Date.parse(task.completed_at), tz); dateSource = 'completed_at_fallback'; }
  else if (project.options.dateFallback === 'due_on' && task.due_on) { workDate = task.due_on; dateSource = 'due_on_fallback'; }

  let startAt: number | null = null;
  let endAt: number | null = null;
  let intervalMinutes: number | null = null;
  const intervalNotes: string[] = [];
  if (startParsed.status === 'ok' && endParsed.status === 'ok') {
    if (!workDate) intervalNotes.push('start/end are time-only and no date could be established');
    else {
      const s = zonedToUtc(startParsed.value.date ?? workDate, startParsed.value.minutes, tz);
      const e = zonedToUtc(endParsed.value.date ?? workDate, endParsed.value.minutes, tz);
      if (e <= s) intervalNotes.push('end time is not after start time');
      else { startAt = s; endAt = e; intervalMinutes = Math.round((e - s) / 60000); }
    }
  } else {
    if (startParsed.status === 'invalid') intervalNotes.push(`start time "${start?.raw}" could not be read`);
    if (endParsed.status === 'invalid') intervalNotes.push(`end time "${end?.raw}" could not be read`);
    if (startParsed.status === 'blank' || endParsed.status === 'blank') intervalNotes.push('start or end time is blank');
  }
  const discrepancyMinutes = intervalMinutes !== null && parsed.minutes !== null ? intervalMinutes - parsed.minutes : null;

  let reasonCode: ReasonCode = 'ok';
  let reasonDetail = 'Counted: duration, date and person are established.';
  if (parsed.status === 'blank') { reasonCode = 'blank_total'; reasonDetail = `Total time (field ${total.chosen.fieldGid} in ${project.name}) is blank.`; }
  else if (parsed.status === 'invalid') { reasonCode = 'invalid_total'; reasonDetail = `Total time "${total.chosen.raw}" could not be parsed (${parsed.notes.join('; ')}).`; }
  else if (!personGid) { reasonCode = 'no_attribution'; reasonDetail = 'Nobody can be identified as having entered this time (no field-change story; assignee fallback is off for this project).'; }
  else if (!workDate) { reasonCode = 'no_date'; reasonDetail = 'No work date could be established (start/end are time-only, no field-change story; date fallback is off).'; }
  else if (nativeCountableFor.has(personGid)) { reasonCode = 'superseded_by_native_entries'; reasonDetail = 'Native Asana time entries exist for this person on this task; the custom total is kept for reference and not double-counted.'; }
  else if (parsed.status === 'zero') { reasonCode = 'zero'; reasonDetail = 'Total time is a genuine zero.'; }

  const countable = reasonCode === 'ok' || reasonCode === 'zero';
  rows.push({
    recordKey: `custom:${task.gid}`, kind: 'asana_custom', taskGid: task.gid, personGid, ownerGid, workDate,
    durationMinutes: parsed.minutes, rawTotal: total.chosen.raw, rawStart: start?.raw ?? null, rawEnd: end?.raw ?? null,
    startAt: countable ? startAt : null, endAt: countable ? endAt : null, intervalMinutes, discrepancyMinutes,
    parseStatus: parsed.status, projectGid: project.gid, fieldGid: total.chosen.fieldGid,
    attributionSource, dateSource, countable, reasonCode, reasonDetail,
    details: {
      parseNotes: parsed.notes,
      intervalNotes,
      fellBackFromProject: total.fellBack ? total.candidates[0]?.project.gid : undefined,
      fieldConflict: total.conflict,
      candidates: total.candidates.map((c) => ({ project: c.project.gid, projectName: c.project.name, fieldGid: c.fieldGid, raw: c.raw, present: c.present })),
      enteredByName: story?.createdByName ?? null,
      storyAt: story ? new Date(story.createdAt).toISOString() : null,
    },
  });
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
