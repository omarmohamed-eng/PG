import { DEFAULT_OPTIONS, DEFAULT_REQUIREMENTS, type FieldMap, type ProjectConfig } from './normalize.js';

export const WORKSPACE_GID = '1202318242154269';
export const FIELD_GIDS = {
  dataTotalTime: '1220654123082988', // "total time" (Data Tasks)
  yammakTotalTime: '1220663920902334', // "Total time" (Yammak)
  estimatedTime: '1208071392530748', // "Estimated time (Text)"
  estimatedDropdown: '1208071392530753', // "Estimated time (Drop down)": only read when the text field is empty, never shown
  startTime: '1209261269888418',
  endTime: '1220662028593887',
  importance: '1204601663373271',
  status: '1208086853596939',
} as const;

const shared: FieldMap = {
  estimated_time: FIELD_GIDS.estimatedTime, estimated_dropdown: FIELD_GIDS.estimatedDropdown, start_time: FIELD_GIDS.startTime, end_time: FIELD_GIDS.endTime,
  importance: FIELD_GIDS.importance, status: FIELD_GIDS.status,
};

/** Projects verified first. Admins can enable more in Settings. */
export const DEFAULT_PROJECTS: ProjectConfig[] = [
  { gid: '1210182543396088', name: 'Yammak', enabled: true, priority: 10, teamSlug: 'marketing', kind: 'brand',
    fieldMap: { ...shared, total_time: FIELD_GIDS.yammakTotalTime }, requirements: { ...DEFAULT_REQUIREMENTS }, options: { ...DEFAULT_OPTIONS } },
  { gid: '1203264719876738', name: 'Data Tasks', enabled: true, priority: 20, teamSlug: 'data', kind: 'team',
    fieldMap: { ...shared, total_time: FIELD_GIDS.dataTotalTime }, requirements: { ...DEFAULT_REQUIREMENTS, start_end: true }, options: { ...DEFAULT_OPTIONS } },
];

/** Fixture-only project used by demo data for the Technical team. */
export const FIXTURE_TECH_PROJECT: ProjectConfig = {
  gid: '1209999000000002', name: 'Technical Backlog (fixture)', enabled: true, priority: 30, teamSlug: 'technical', kind: 'team',
  fieldMap: { ...shared, total_time: FIELD_GIDS.dataTotalTime }, requirements: { ...DEFAULT_REQUIREMENTS }, options: { ...DEFAULT_OPTIONS },
};
