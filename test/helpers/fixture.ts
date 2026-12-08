import { readFileSync } from 'node:fs';
import type { AsanaTaskData, FieldStory, NativeEntry, ProjectConfig } from '../../src/asana/normalize.js';
import { DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT } from '../../src/asana/defaults.js';

export interface FixtureDoc {
  tasks: AsanaTaskData[];
  stories: Record<string, { gid: string; resource_subtype: string; created_at: string; created_by: { gid: string; name: string }; custom_field?: { gid: string }; new_text_value?: string }[]>;
  time_entries: Record<string, { gid: string; duration_minutes: number; entered_on: string; created_by: { gid: string }; attributable_to?: { gid: string } }[]>;
  projects: { gid: string; name: string; custom_field_settings: { custom_field: { gid: string; name: string; type: string; resource_subtype: string } }[] }[];
}

export const loadFixture = (): FixtureDoc => JSON.parse(readFileSync(new URL('../../fixtures/asana/asana.json', import.meta.url), 'utf8')) as FixtureDoc;

export function projectsMap(): Map<string, ProjectConfig> {
  return new Map([...DEFAULT_PROJECTS, FIXTURE_TECH_PROJECT].map((p) => [p.gid, structuredClone(p)]));
}

export function storiesFor(doc: FixtureDoc, gid: string): FieldStory[] {
  return (doc.stories[gid] ?? []).filter((s) => s.resource_subtype.endsWith('custom_field_changed')).map((s) => ({
    gid: s.gid, fieldGid: s.custom_field?.gid ?? null, createdByGid: s.created_by.gid, createdByName: s.created_by.name, createdAt: Date.parse(s.created_at), newValue: s.new_text_value ?? null,
  }));
}

export function nativeFor(doc: FixtureDoc, gid: string): NativeEntry[] {
  return (doc.time_entries[gid] ?? []).map((e) => ({ gid: e.gid, durationMinutes: e.duration_minutes, enteredOn: e.entered_on, createdByGid: e.created_by.gid, attributableToGid: e.attributable_to?.gid ?? null }));
}

export function effectiveProjects(doc: FixtureDoc, task: AsanaTaskData): string[] {
  let t: AsanaTaskData | undefined = task;
  for (let i = 0; t && i < 10; i++) {
    const own = (t.memberships ?? []).map((m) => m.project?.gid).filter((g): g is string => !!g);
    if (own.length) return own;
    const parentGid: string | undefined = t.parent?.gid;
    t = parentGid ? doc.tasks.find((x) => x.gid === parentGid) : undefined;
  }
  return [];
}
