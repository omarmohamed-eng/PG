// Generates fixtures/asana/asana.json — FIXTURE data shaped like Asana API responses.
// Project and custom-field GIDs are the real configuration values; user and other task GIDs are fixtures.
import { writeFileSync } from 'node:fs';
const P = { yammak: { gid: '1210182543396088', name: 'Yammak' }, data: { gid: '1203264719876738', name: 'Data Tasks' }, tech: { gid: '1209999000000002', name: 'Technical Backlog (fixture)' } };
const F = { ttData: '1220654123082988', ttYam: '1220663920902334', est: '1208071392530748', start: '1209261269888418', end: '1220662028593887', imp: '1204601663373271', status: '1208086853596939' };
const U = {
  raha: { gid: '1209100000000001', name: 'Raha' }, omar: { gid: '1209100000000002', name: 'Omar' }, mona: { gid: '1209100000000003', name: 'Mona' },
  zeinab: { gid: '1209100000000004', name: 'Zeinab' }, islam: { gid: '1209100000000005', name: 'Islam' }, nour: { gid: '1209100000000006', name: 'Nour' },
  ahmed: { gid: '1209100000000007', name: 'Ahmed' },
};
const fieldDefs = {
  [F.ttData]: { name: 'total time', type: 'text' }, [F.ttYam]: { name: 'Total time', type: 'text' }, [F.est]: { name: 'Estimated time', type: 'text' },
  [F.start]: { name: 'Start Time', type: 'text' }, [F.end]: { name: 'End time', type: 'text' }, [F.imp]: { name: 'Importance', type: 'enum' }, [F.status]: { name: 'Status', type: 'enum' },
};
function cf(gid, value) {
  const d = fieldDefs[gid];
  if (d.type === 'enum') return { gid, name: d.name, type: 'enum', resource_subtype: 'enum', enum_value: value ? { gid: `${gid}-${value}`, name: value } : null, display_value: value ?? null };
  return { gid, name: d.name, type: 'text', resource_subtype: 'text', text_value: value ?? null, display_value: value ?? null };
}
const link = (gid) => `https://app.asana.com/0/0/${gid}/f`;
function task(gid, name, o) {
  const fields = Object.entries(o.fields ?? {}).map(([k, v]) => cf(F[k], v));
  return {
    gid, resource_type: 'task', name, notes: o.notes ?? '', assignee: o.assignee ?? null, completed: !!o.completed_at, completed_at: o.completed_at ?? null,
    due_on: o.due_on ?? null, parent: o.parent ? { gid: o.parent } : null, permalink_url: link(gid), modified_at: o.modified_at ?? '2026-11-29T15:10:00.000Z',
    memberships: (o.projects ?? []).map((p) => ({ project: { gid: p.gid, name: p.name } })), custom_fields: fields,
  };
}
const story = (gid, field, by, at, value) => ({ gid, resource_type: 'story', resource_subtype: 'text_custom_field_changed', created_at: at, created_by: by, custom_field: { gid: field, name: fieldDefs[field].name }, new_text_value: value, text: `changed ${fieldDefs[field].name} to "${value}"` });
const comment = (gid, by, at, text) => ({ gid, resource_type: 'story', resource_subtype: 'comment_added', created_at: at, created_by: by, text });

const tasks = [
  task('1220718539442545', 'Raha | Update Journey Steps', { projects: [P.yammak, P.data], assignee: U.raha, completed_at: '2026-11-29T15:10:00.000Z',
    notes: 'Update the Yammak journey steps document with the new onboarding flow.', fields: { ttYam: null, ttData: '2h ', start: '3:55 PM', end: '6:02 PM', est: '2h', status: 'Done', imp: 'High' } }),
  task('1220774158083277', 'Raha | Weekly Report', { projects: [P.data], assignee: U.raha, completed_at: '2026-11-29T12:45:00.000Z',
    notes: 'Prepare the weekly data report for management.', fields: { ttYam: null, ttData: '1h 30m', start: '1:27 PM', end: '3:35 PM', est: '1.5h', status: 'Done', imp: 'Medium' } }),
  task('1209200000000003', 'Omar | Clean CRM export', { projects: [P.data], assignee: U.omar, notes: 'Deduplicate CRM export rows.', fields: { ttData: 'ساعة ونص', start: '10:00 AM', end: '11:30 AM', status: 'In progress' } }),
  task('1209200000000004', 'Mona | Dashboard QA', { projects: [P.data], assignee: U.mona, completed_at: '2026-11-29T10:00:00.000Z', notes: '', fields: { ttData: null, status: 'Done' } }),
  task('1209200000000005', 'Mona | Survey coding', { projects: [P.data], assignee: U.mona, notes: 'Code open-ended answers.', fields: { ttData: 'تلاتة وربع H', status: 'In progress' } }),
  task('1209200000000006', 'Omar | Ad-hoc pull', { projects: [P.data], assignee: U.omar, notes: 'Quick data pull for sales.', fields: { ttData: 'a while', status: 'In progress' } }),
  task('1209200000000007', 'Raha | Data dictionary', { projects: [P.data], assignee: U.raha, completed_at: '2026-11-26T12:00:00.000Z', notes: 'Document table columns.', fields: { ttData: '45m', status: 'Done' }, modified_at: '2026-11-26T12:00:00.000Z' }),
  task('1209200000000009', 'Raha | Monthly KPIs', { projects: [P.data], assignee: U.raha, completed_at: '2026-11-25T11:00:00.000Z', notes: 'Monthly KPI pack.', fields: { ttData: '3,5 h', start: '10:00 AM', end: '1:30 PM', status: 'Done' }, modified_at: '2026-11-25T11:00:00.000Z' }),
  task('1209200000000011', 'Journey: Onboarding EN', { projects: [P.yammak], assignee: U.zeinab, notes: 'Parent task for the onboarding journey.', fields: { ttYam: null, status: 'In progress' } }),
  task('1209200000000111', 'Content', { parent: '1209200000000011', assignee: U.zeinab, notes: 'Write the journey content.', fields: { ttYam: '30 دقيقة', start: '9:10 AM', end: '9:40 AM' } }),
  task('1209200000001111', 'Content review', { parent: '1209200000000111', assignee: U.zeinab, notes: 'Review content with stakeholders.', completed_at: '2026-11-29T08:05:00.000Z', fields: { ttYam: 'ستين دقيقة', start: '10:00', end: '11:00' } }),
  task('1209200000000012', 'Yammak | Campaign brief', { projects: [P.yammak, P.data], assignee: U.nour, notes: 'Brief for the December campaign.', fields: { ttYam: '1h', ttData: '2h', status: 'In progress' } }),
  task('1209200000000021', 'API rate limit fix', { projects: [P.tech], assignee: U.ahmed, notes: 'Handle 429 responses.', completed_at: '2026-11-29T09:30:00.000Z', fields: { ttData: '3H', start: '9:00 AM', end: '12:00 PM', status: 'Done' } }),
];
const stories = {
  '1220718539442545': [comment('s-a1-c', U.raha, '2026-11-29T12:00:00.000Z', 'Starting after lunch'), story('s-a1-1', F.ttData, U.raha, '2026-11-29T15:05:00.000Z', '2h ')],
  '1220774158083277': [story('s-a2-1', F.ttData, U.raha, '2026-11-29T12:40:00.000Z', '1h 30m')],
  '1209200000000003': [story('s-t3-1', F.ttData, U.omar, '2026-11-29T08:35:00.000Z', 'ساعة ونص')],
  '1209200000000005': [story('s-t5-1', F.ttData, U.omar, '2026-11-29T11:00:00.000Z', 'تلاتة وربع H')],
  '1209200000000006': [story('s-t6-1', F.ttData, U.omar, '2026-11-29T11:30:00.000Z', 'a while')],
  '1209200000000009': [story('s-t9-1', F.ttData, U.raha, '2026-11-25T07:00:00.000Z', '3,5 h')],
  '1209200000000111': [story('s-y1a-1', F.ttYam, U.zeinab, '2026-11-29T06:40:00.000Z', '30 دقيقة')],
  '1209200000001111': [story('s-y1a1-1', F.ttYam, U.zeinab, '2026-11-29T07:50:00.000Z', 'ستين دقيقة')],
  '1209200000000012': [story('s-y2-1', F.ttYam, U.nour, '2026-11-29T09:00:00.000Z', '1h'), story('s-y2-2', F.ttData, U.nour, '2026-11-29T09:01:00.000Z', '2h')],
  '1209200000000021': [story('s-t8-1', F.ttData, U.ahmed, '2026-11-29T06:00:00.000Z', '3H')],
};
const time_entries = {
  '1209200000000011': [
    { gid: 'te-1', resource_type: 'time_tracking_entry', duration_minutes: 45, entered_on: '2026-11-29', created_by: U.zeinab, attributable_to: U.zeinab },
    { gid: 'te-2', resource_type: 'time_tracking_entry', duration_minutes: 30, entered_on: '2026-11-29', created_by: U.zeinab, attributable_to: U.islam },
  ],
};
const settingsFor = (gids) => gids.map((g) => ({ gid: `cfs-${g}`, custom_field: { gid: g, name: fieldDefs[g].name, type: fieldDefs[g].type, resource_subtype: fieldDefs[g].type } }));
const projects = [
  { ...P.yammak, custom_field_settings: settingsFor([F.ttYam, F.est, F.start, F.end, F.imp, F.status]) },
  { ...P.data, custom_field_settings: settingsFor([F.ttData, F.est, F.start, F.end, F.imp, F.status]) },
  { ...P.tech, custom_field_settings: settingsFor([F.ttData, F.est, F.start, F.end, F.imp, F.status]) },
];
const doc = { _comment: 'FIXTURE data shaped like Asana API responses. Not live data.', workspace: { gid: '1202318242154269', name: 'digi-tell.co' },
  me: { gid: '1209100000000099', name: 'Fixture Admin', workspaces: [{ gid: '1202318242154269', name: 'digi-tell.co' }] },
  users: Object.values(U), projects, tasks, stories, time_entries };
writeFileSync(new URL('./asana.json', import.meta.url), JSON.stringify(doc, null, 2) + '\n');
console.log(`wrote ${tasks.length} tasks`);
