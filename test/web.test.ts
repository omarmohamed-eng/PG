import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { closePool, q, q1 } from '../src/db.js';
import { handle } from '../src/web/server.js';
import { apiFor, syncProjects } from '../src/asana/sync.js';
import type { AsanaClient } from '../src/asana/client.js';
import { createInvite, setGrant, upsertUser } from '../src/services/auth.js';
import { hashPassword, hmacSha256Hex } from '../src/lib/crypto.js';
import { generateWeekDrafts } from '../src/services/journeys.js';
import { DEFAULT_SCHEDULE } from '../src/lib/schedule.js';
import { csvCell } from '../src/lib/csv.js';
import { zonedToUtc } from '../src/lib/time.js';
import { personId, resetDb } from './helpers/db.js';

let base = '';
let server: http.Server;
const PW = 'correct horse battery staple';
const jar: Record<string, string> = {};

async function req(who: string | null, method: string, path: string, body?: Record<string, string>, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { cookie: `lang=en${who && jar[who] ? `; sid=${jar[who]}` : ''}`, ...headers };
  let payload: string | undefined;
  if (body) {
    h['content-type'] = 'application/x-www-form-urlencoded';
    if (who && jar[`${who}:csrf`] && !('_csrf' in body)) body = { ...body, _csrf: jar[`${who}:csrf`] as string };
    payload = new URLSearchParams(body).toString();
  }
  const r = await fetch(base + path, { method, headers: h, body: payload, redirect: 'manual' });
  return { status: r.status, text: await r.text(), headers: r.headers };
}
async function loginAs(who: string, email: string) {
  const r = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email, password: PW }) });
  expect(r.status).toBe(303);
  jar[who] = (r.headers.get('set-cookie') ?? '').split(';')[0]?.replace('sid=', '') as string;
  const page = await req(who, 'GET', '/journeys');
  jar[`${who}:csrf`] = /name="_csrf" value="([0-9a-f]+)"/.exec(page.text)?.[1] ?? '';
}
async function mkUser(email: string, opts: { admin?: boolean; person?: string; grants?: [string, string, string][] } = {}) {
  const id = await upsertUser(email, email.split('@')[0] as string, { isAdmin: opts.admin, personId: opts.person ? await personId(opts.person) : null, lang: 'en' });
  await q('update users set password_hash = $1 where id = $2', [await hashPassword(PW), id]);
  for (const [t, s, r] of opts.grants ?? []) await setGrant(id, t as 'team', s, r as 'viewer');
  return id;
}

beforeAll(async () => {
  await resetDb();
  await syncProjects((await apiFor('demo')) as AsanaClient, 'demo', 'full');
  await q("insert into journeys (name, language, priority, completed) values ('Referral AR','ar',1,false),('Payments EN','en',20,false),('Onboarding EN','en',10,false),('Old EN','en',0,true)");
  await mkUser('admin@t.test', { admin: true });
  await mkUser('viewer@t.test', { grants: [['team', 'data', 'viewer']] });
  await mkUser('raha@t.test', { person: 'Raha', grants: [['team', 'data', 'viewer']] });
  await mkUser('mkt@t.test', { grants: [['team', 'marketing', 'editor']] });
  await mkUser('yammak@t.test', { grants: [['project', '1210182543396088', 'viewer']] });
  server = http.createServer((a, b) => void handle(a, b));
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const [k, e] of [['admin', 'admin@t.test'], ['viewer', 'viewer@t.test'], ['raha', 'raha@t.test'], ['mkt', 'mkt@t.test'], ['yammak', 'yammak@t.test']]) await loginAs(k as string, e as string);
});
afterAll(async () => { server.close(); await closePool(); });

describe('authentication', () => {
  it('redirects anonymous users and rejects bad passwords', async () => {
    expect((await req(null, 'GET', '/team/data')).status).toBe(303);
    const r = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=admin%40t.test&password=wrong' });
    expect(r.status).toBe(401);
  });
  it('single-use invite links set a password once', async () => {
    const id = await upsertUser('new@t.test', 'New');
    const token = await createInvite(id, null);
    expect((await req(null, 'GET', `/invite/${token}`)).status).toBe(200);
    expect((await req(null, 'POST', `/invite/${token}`, { password: 'short' })).status).toBe(400);
    expect((await req(null, 'POST', `/invite/${token}`, { password: 'a long enough password' })).status).toBe(303);
    expect((await req(null, 'GET', `/invite/${token}`)).status).toBe(410);
    const r = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: 'new@t.test', password: 'a long enough password' }) });
    expect(r.status).toBe(303);
  });
});

describe('server-side permissions', () => {
  it('team viewer sees only their team and cannot export, edit or open settings', async () => {
    expect((await req('viewer', 'GET', '/team/data?date=2026-11-29')).status).toBe(200);
    expect((await req('viewer', 'GET', '/team/marketing')).status).toBe(403);
    expect((await req('viewer', 'GET', '/export.csv?team=data&from=2026-11-29&to=2026-11-29')).status).toBe(403);
    expect((await req('viewer', 'GET', '/settings')).status).toBe(403);
    expect((await req('viewer', 'POST', '/settings/mode', { dataMode: 'live' })).status).toBe(403);
    expect((await req('viewer', 'POST', '/api/idle', { person_id: String(await personId('Omar')), date: '2026-11-29', start: '10:00', end: '11:00', reason: 'x' })).status).toBe(403);
    expect((await req('viewer', 'POST', '/api/timer', { person_id: String(await personId('Omar')), action: 'start' })).status).toBe(403);
  });
  it('project-level grant limits tasks to that project', async () => {
    expect((await req('yammak', 'GET', '/tasks/1220718539442545')).status).toBe(200); // Yammak + Data Tasks
    expect((await req('yammak', 'GET', '/tasks/1220774158083277')).status).toBe(403); // Data Tasks only
    const list = await req('yammak', 'GET', '/tasks');
    expect(list.text).toContain('Content review');
    expect(list.text).not.toContain('Weekly Report');
    expect((await req('yammak', 'GET', '/team/data')).status).toBe(403);
  });
  it('POST without CSRF token or from another origin is rejected', async () => {
    expect((await req('admin', 'POST', '/settings/mode', { dataMode: 'demo', _csrf: 'nope' })).status).toBe(403);
    expect((await req('admin', 'POST', '/settings/mode', { dataMode: 'demo' }, { origin: 'https://evil.example' })).status).toBe(403);
  });
  it('team editor can export their team only, and CSV respects project access', async () => {
    const ok = await req('mkt', 'GET', '/export.csv?team=marketing&from=2026-11-29&to=2026-11-29');
    expect(ok.status).toBe(200);
    expect(ok.text).toContain('Content review');
    expect((await req('mkt', 'GET', '/export.csv?team=data&from=2026-11-29&to=2026-11-29')).status).toBe(403);
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });
});

describe('acceptance tasks in task detail', () => {
  it('1220718539442545 shows raw "2h " parsed to 120 min with 3:55 PM–6:02 PM and +7 discrepancy', async () => {
    const r = await req('admin', 'GET', '/tasks/1220718539442545');
    expect(r.text).toContain('&quot;2h &quot;');
    expect(r.text).toContain('120 min = 2h 00m');
    expect(r.text).toContain('3:55 PM');
    expect(r.text).toContain('6:02 PM');
    expect(r.text).toContain('+7 min');
    expect(r.text).toContain('✓ Counted');
  });
  it('1220774158083277 shows raw "1h 30m" parsed to 90 min with 1:27 PM–3:35 PM and +38 discrepancy', async () => {
    const r = await req('admin', 'GET', '/tasks/1220774158083277');
    expect(r.text).toContain('&quot;1h 30m&quot;');
    expect(r.text).toContain('90 min = 1h 30m');
    expect(r.text).toContain('1:27 PM');
    expect(r.text).toContain('3:35 PM');
    expect(r.text).toContain('+38 min');
  });
  it('the Data page for 29 Nov now shows Raha’s recorded hours (was zero)', async () => {
    const r = await req('admin', 'GET', '/team/data?date=2026-11-29');
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(r.text)?.[0] ?? '';
    expect(row).toContain('3h 30m'); // 120 + 90
    expect(row).toContain('46.9%'); // 253 verified of the 540 minute shift (no fixed break; after-shift minutes excluded)
  });
  it('historical dates work', async () => {
    const r = await req('admin', 'GET', '/team/data?date=2026-11-25');
    expect(r.text).toContain('3h 30m'); // Raha 3,5 h on 25 Nov
  });
});

describe('timers, sessions and idle', () => {
  it('an employee can run their own persistent timer but not record idle', async () => {
    const raha = String(await personId('Raha'));
    expect((await req('raha', 'POST', '/api/timer', { person_id: raha, action: 'start', task_gid: '1220774158083277' })).status).toBe(303);
    expect((await req('raha', 'POST', '/api/timer', { person_id: raha, action: 'start' })).status).toBe(400);
    expect((await req('raha', 'POST', '/api/timer', { person_id: raha, action: 'pause' })).status).toBe(303);
    expect((await req('raha', 'POST', '/api/timer', { person_id: raha, action: 'resume' })).status).toBe(303);
    expect((await req('raha', 'POST', '/api/timer', { person_id: raha, action: 'stop' })).status).toBe(303);
    const segs = await q("select * from work_sessions where person_id = $1 and kind = 'timer'", [Number(raha)]);
    expect(segs).toHaveLength(2);
    expect((await req('raha', 'POST', '/api/idle', { person_id: raha, date: '2026-11-29', start: '10:00', end: '11:00', reason: 'x' })).status).toBe(403);
  });
  it('a team editor records manual sessions and confirmed idle', async () => {
    const z = String(await personId('Zeinab'));
    expect((await req('mkt', 'POST', '/api/sessions', { person_id: z, date: '2026-11-26', start: '09:00', end: '10:30', note: 'workshop' })).status).toBe(303);
    expect((await req('mkt', 'POST', '/api/sessions', { person_id: z, date: '2026-11-26', start: '11:00', end: '10:30' })).status).toBe(400);
    expect((await req('mkt', 'POST', '/api/idle', { person_id: z, date: '2026-11-26', start: '13:00', end: '15:00', reason: 'Waiting for assets' })).status).toBe(303);
    const page = await req('mkt', 'GET', '/team/marketing?date=2026-11-26');
    const row = /Zeinab<\/a>[\s\S]*?<\/tr>/.exec(page.text)?.[0] ?? '';
    expect(row).toContain('1h 30m'); // recorded
    expect(row).toContain('16.7%'); // 90 of the 540 minute shift (no fixed break)
    expect(row).toContain('2h 00m'); // confirmed idle 13:00–15:00, recorded by the team editor (no fixed break is taken out of it)
  });
});

describe('Asana webhooks', () => {
  it('handshake, signature, heartbeat and event queueing', async () => {
    const hook = await q1<{ id: number }>("insert into webhooks (source, resource_gid) values ('demo', '1203264719876738') returning id");
    const url = `/api/asana/webhook/${hook?.id}`;
    const secret = 'fixture-secret-0123456789abcdef';
    const hs = await req(null, 'POST', url, undefined, { 'x-hook-secret': secret });
    expect(hs.status).toBe(200);
    expect(hs.headers.get('x-hook-secret')).toBe(secret);
    expect((await req(null, 'POST', url, undefined, { 'x-hook-secret': 'another-secret-123' })).status).toBe(409);
    const body = JSON.stringify({ events: [{ action: 'changed', created_at: new Date(Date.now() - 1500).toISOString(), resource: { gid: '1220774158083277', resource_type: 'task' } }] });
    const send = (b: string, sig: string) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hook-signature': sig }, body: b });
    expect((await send(body, 'deadbeef')).status).toBe(401);
    expect((await send(body, hmacSha256Hex(secret, body))).status).toBe(200);
    const ev = await q<{ delivery_ms: number; payload: { events: unknown[] } }>('select delivery_ms, payload from webhook_events');
    expect(ev).toHaveLength(1);
    expect(ev[0]?.delivery_ms).toBeGreaterThanOrEqual(1500);
    const hb = JSON.stringify({ events: [] });
    expect((await send(hb, hmacSha256Hex(secret, hb))).status).toBe(200);
    expect((await q1<{ last_heartbeat_at: Date | null }>('select last_heartbeat_at from webhooks where id = $1', [hook?.id]))?.last_heartbeat_at).not.toBeNull();
  });
});

describe('journey drafts', () => {
  it('one journey per workday, English incomplete first, suffix, owners, no duplicates', async () => {
    await q("insert into people (display_name, team_slug) values ('Designer', 'marketing'), ('Zeinab Aziz', 'marketing'), ('Eslam Osama', 'marketing')");
    const owners = { content: null, flow: null, design: await personId('Designer'), execute: null };
    const first = await generateWeekDrafts('2026-11-30', DEFAULT_SCHEDULE, owners);
    const again = await generateWeekDrafts('2026-11-30', DEFAULT_SCHEDULE, owners);
    expect(again).toEqual([]);
    expect(first.map((x) => [x.date, x.journey])).toEqual([['2026-11-29', 'Onboarding EN'], ['2026-11-30', 'Payments EN'], ['2026-12-01', 'Referral AR']]);
    const d = await q<{ title: string; owner_label: string; minutes: number }>("select title, owner_label, minutes from journey_drafts where work_date = '2026-11-29' order by sort");
    expect(d).toEqual([
      { title: 'Onboarding EN – Content (last version)', owner_label: 'Zeinab Aziz', minutes: 30 },
      { title: 'Onboarding EN – Flow Chart (last version)', owner_label: 'Zeinab Aziz', minutes: 30 },
      { title: 'Onboarding EN – Design (last version)', owner_label: 'Designer', minutes: 60 },
      { title: 'Onboarding EN – Execute (last version)', owner_label: 'Eslam Osama', minutes: 60 },
    ]);
  });
});

describe('overview, periods and sync state', () => {
  it('home goes to the overview, which shows only the teams a user may see', async () => {
    expect((await req('admin', 'GET', '/')).headers.get('location')).toBe('/overview');
    const a = await req('admin', 'GET', '/overview?from=2026-11-29&to=2026-11-29');
    expect(a.status).toBe(200);
    for (const t of ['marketing', 'technical', 'data']) expect(a.text).toContain(`data-team="${t}"`);
    const v = await req('viewer', 'GET', '/overview?from=2026-11-29&to=2026-11-29');
    expect(v.text).toContain('data-team="data"');
    expect(v.text).not.toContain('data-team="marketing"');
    expect((await req('yammak', 'GET', '/overview')).status).toBe(403);
  });
  it('a period sums the days; today/yesterday shortcuts are offered', async () => {
    const r = await req('admin', 'GET', '/team/data?from=2026-11-25&to=2026-11-29');
    expect(r.status).toBe(200);
    expect(r.text).toContain('Totals over the selected days');
    expect(r.text).toContain('Yesterday');
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(r.text)?.[0] ?? '';
    expect(row).toContain('7h 45m'); // 210 on 25 Nov + 45 on 26 Nov (no change record: dated by completion) + 120 + 90 on 29 Nov
  });
  it('a team viewer sees their people’s work even when it sits in a project outside the team', async () => {
    await q("update projects set team_slug = null where gid = '1203264719876738'");
    const r = await req('viewer', 'GET', '/team/data?date=2026-11-29');
    await q("update projects set team_slug = 'data' where gid = '1203264719876738'");
    const row = /Raha<\/a>[\s\S]*?<\/tr>/.exec(r.text)?.[0] ?? '';
    expect(row).toContain('3h 30m');
  });
  it('live mode with no finished import says the numbers are incomplete; presence is never invented', async () => {
    await q(`insert into settings (key, value) values ('dataMode', '"live"') on conflict (key) do update set value = excluded.value`);
    const r = await req('admin', 'GET', '/team/data');
    expect(r.text).toContain('Numbers are still incomplete');
    expect(r.text).toContain('No data has been imported from Asana yet.');
    await q(`insert into sync_state (key, value) values ('progress:live', $1), ('coverage:live', $2) on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ state: 'fetching', phase: 'open', mode: 'full', updatedAt: new Date().toISOString(), tasksSeen: 700, tasksProcessed: 650 }), JSON.stringify({ recentAt: new Date().toISOString() })]);
    const r2 = await req('admin', 'GET', '/overview');
    expect(r2.text).toContain('Importing from Asana (open and upcoming tasks) · 650 tasks so far');
    expect(r2.text).toContain('✓ Activity since yesterday: imported');
    expect(r2.text).toContain('… Earlier completed tasks: not imported yet');
    await q(`update settings set value = '"demo"' where key = 'dataMode'`);
    const person = await req('admin', 'GET', `/team/data/person/${await personId('Raha')}?from=2026-11-29&to=2026-11-29`);
    expect(person.text).toContain('Online status: not available');
  });
});

describe('tasks imported but not processed yet (seen on the server: AIVI | Get Campaigns)', () => {
  const gid = '1220928447172542';
  it('are shown as "not processed yet", never as empty Total time; processing then yields the real value', async () => {
    const cf = [
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '9:05 am', display_value: '9:05 am' },
      { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '9:15 am', display_value: '9:15 am' },
      { gid: '1220654123082988', name: 'total time', type: 'text', text_value: '10 mins', display_value: '10 mins' },
      { gid: '1220663920902334', name: 'Total time', type: 'text', text_value: null, display_value: null },
    ];
    const memberships = [{ project: { gid: '1207737260357608', name: 'AIVI' } }, { project: { gid: '1203264719876738', name: 'Data Tasks' } }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'AIVI | Get Campaigns', 'update our row channel data', '1209100000000001', 'Raha', true, '2026-11-29T07:20:00Z', '2026-11-29T07:20:00Z', $2, $3, $4)`,
    [gid, JSON.stringify(cf), JSON.stringify(memberships), ['1207737260357608', '1203264719876738']]);
    await q(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ('demo', 's-aivi-1', $1, '1220654123082988', '1209100000000001', 'Raha', '2026-11-29T07:16:00Z', '10 mins')`, [gid]);
    const before = await req('admin', 'GET', '/review?from=2026-11-29&to=2026-11-29');
    const row = new RegExp(`data-task="${gid}"[\\s\\S]*?</tr>`).exec(before.text)?.[0] ?? '';
    expect(row).toContain('data-issue="not_processed"');
    expect(row).not.toContain('Total time is empty');
    expect((await req('admin', 'GET', `/tasks/${gid}`)).text).toContain('Not processed yet');

    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', null); // what the worker now does at start-up
    const detail = await req('admin', 'GET', `/tasks/${gid}`);
    expect(detail.text).toContain('&quot;10 mins&quot;');
    expect(detail.text).toContain('10 min = 0h 10m');
    expect(detail.text).toContain('9:05 am');
    expect(detail.text).toContain('✓ Counted');
    const after = await req('admin', 'GET', '/review?from=2026-11-29&to=2026-11-29');
    expect(new RegExp(`data-task="${gid}"[\\s\\S]*?</tr>`).exec(after.text)?.[0]).not.toContain('not_processed');
    await q("delete from time_records where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from field_stories where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [gid]);
  });
});

describe('comments with from–to ranges', () => {
  const gid = '1220990000000777';
  it('are shown on the task with their sum; Data Review warns only when the sum disagrees with the Total', async () => {
    const cf = [{ gid: '1220654123082988', name: 'total time', type: 'text', text_value: '47m', display_value: '47m' }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Report with breaks', 'desc', '1209100000000001', 'Raha', false, '2026-11-29T09:10:00Z', $2, $3, $4)`,
    [gid, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
    await q(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ('demo', 's-cm-1', $1, '1220654123082988', '1209100000000001', 'Raha', '2026-11-29T09:05:00Z', '47m')`, [gid]);
    await q(`insert into task_comments (source, gid, task_gid, created_by_gid, created_by_name, created_at, text) values ('demo', 'c-cm-1', $1, '1209100000000001', 'Raha', '2026-11-29T09:04:00Z', $2)`,
      [gid, 'من الساعة 10:03 لـ 10:20 ومن 10:30 لـ 11:00 <b>x</b>']);
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [gid]);
    const detail = await req('admin', 'GET', `/tasks/${gid}`);
    expect(detail.text).toContain('id="task-comments"');
    // the person's page shows the comments under each task, next to the description
    const personPage = (await req('admin', 'GET', `/team/data/person/${await personId('Raha')}?from=2026-11-29&to=2026-11-29`)).text;
    const card = new RegExp(`id="task-${gid}"[\\s\\S]*?</article>`).exec(personPage)?.[0] ?? '';
    expect(card).toContain('data-comment="c-cm-1"');
    expect(card).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(card).toContain('10:03 AM–10:20 AM');
    expect(detail.text).toContain('&lt;b&gt;x&lt;/b&gt;'); // comment text is escaped
    expect(detail.text).toContain('data-comment-minutes="47"');
    expect(detail.text).toContain('10:03 AM–10:20 AM'); // 12-hour clock with AM/PM
    expect(detail.text).toContain('matches the Total');
    const row = async () => new RegExp(`data-task="${gid}"[\\s\\S]*?</tr>`).exec((await req('admin', 'GET', '/review?from=2026-11-29&to=2026-11-29')).text)?.[0] ?? '';
    expect(await row()).not.toContain('comment_mismatch');

    await q("update task_comments set text = '10:03 - 10:20' where gid = 'c-cm-1'");
    await reprocess('demo', [gid]);
    expect(await row()).toContain('data-issue="comment_mismatch"');
    expect((await req('admin', 'GET', `/tasks/${gid}`)).text).toContain('differs from the Total by -30');
    // the Total stays what is counted
    expect((await q<{ duration_minutes: number }>("select duration_minutes from time_records where source = 'demo' and task_gid = $1", [gid]))[0]?.duration_minutes).toBe(47);
    await q("delete from time_records where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from field_stories where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from task_comments where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [gid]);
  });
});

describe('task fields', () => {
  it('only the six fields the owner asked for are shown, in his order; other Asana fields are left out', async () => {
    const gid = '1220990000000999';
    const cf = [{ gid: '1220770548767644', name: 'Approved actual hours', type: 'number', number_value: 2 }, { gid: '1220663920902334', name: 'Total time', type: 'text', text_value: null },
      { gid: '1220654123082988', name: 'total time', type: 'text', text_value: '25 M' }, { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '11:10' },
      { gid: '1208071392530753', name: 'Estimated time (Drop down)', type: 'multi_enum', display_value: '1 hour' }, { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '9:45' },
      { gid: '1208086853596939', name: 'Status', type: 'enum', enum_value: { name: 'Completed' } }, { gid: '1208071392530748', name: 'Estimated time (Text)', type: 'text', text_value: '25 M' },
      { gid: '1204601663373271', name: 'Importance', type: 'multi_enum', display_value: 'V Important' }, { gid: '1220770720284525', name: 'Reviewed estimated hours', type: 'number', number_value: null }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Fields order zz', 'desc', '1209100000000001', 'Raha', false, now(), $2, $3, $4)`, [gid, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
    const detail = (await req('admin', 'GET', `/tasks/${gid}`)).text;
    const table = /id="task-fields"[\s\S]*?<\/table>/.exec(detail)?.[0] ?? '';
    expect([...table.matchAll(/data-field="(\w+)"/g)].map((m) => m[1])).toEqual(['importance', 'estimated_time', 'status', 'start_time', 'end_time', 'total_time']);
    for (const hidden of ['Approved actual hours', 'Reviewed estimated hours', 'Drop down']) expect(detail).not.toContain(hidden);
    const list = (await req('admin', 'GET', '/tasks?q=Fields+order+zz')).text;
    const row = /<tr><td data-label="Task"><a href="\/tasks\/1220990000000999"[\s\S]*?<\/tr>/.exec(list)?.[0] ?? '';
    expect([...row.matchAll(/data-field="(\w+)">(?:<bdi>([^<]*)<\/bdi>)?/g)].map((m) => `${m[1]}=${m[2] ?? ''}`)).toEqual(['importance=V Important', 'estimated_time=25 M', 'status=Completed', 'start_time=9:45', 'end_time=11:10', 'total_time=25 M']);
    await q("delete from time_records where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [gid]);
  });
});

describe('Start→End against the Total', () => {
  it('a Start→End longer than the Total is normal and never a warning; only a Total longer than its Start→End is', async () => {
    // fixture: 1220718539442545 Total 120, Start→End 127 (+7); 1220774158083277 Total 90, Start→End 128 (+38)
    const person = `/team/data/person/${await personId('Raha')}?from=2026-11-29&to=2026-11-29`;
    const cell = (page: string, g: string) => /<td data-label="Discrepancy"[^>]*>[\s\S]*?<\/td>/.exec(new RegExp(`id="task-${g}"[\\s\\S]*?</article>`).exec(page)?.[0] ?? '')?.[0] ?? '';
    const page = (await req('admin', 'GET', person)).text;
    for (const [g, text] of [['1220718539442545', '+7 min'], ['1220774158083277', '+38 min']] as const) { expect(cell(page, g)).toContain(text); expect(cell(page, g)).not.toContain('class="warn"'); }
    const review = (await req('admin', 'GET', '/review?from=2026-11-29&to=2026-11-29&team=data')).text;
    expect(new RegExp('data-task="1220774158083277"[\\s\\S]*?</tr>').exec(review)?.[0]).not.toContain('data-issue="discrepancy"');
    // a Total of 3 hours inside a 128 minute Start→End cannot be right
    await q("update time_records set duration_minutes = 180, discrepancy_minutes = -52 where source = 'demo' and task_gid = '1220774158083277' and is_current");
    expect(cell((await req('admin', 'GET', person)).text, '1220774158083277')).toContain('class="warn"');
    expect(new RegExp('data-task="1220774158083277"[\\s\\S]*?</tr>').exec((await req('admin', 'GET', '/review?from=2026-11-29&to=2026-11-29&team=data')).text)?.[0]).toContain('data-issue="discrepancy"');
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', ['1220774158083277']);
  });
});

describe('the "needs fixing" count', () => {
  it('links to the list of exactly those tasks, each with its reason; an open task waiting for completion is not a mistake', async () => {
    const gid = '1220990000000555';
    const cf = [{ gid: '1220654123082988', name: 'total time', type: 'text', text_value: '8', display_value: '8' },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '10:00 AM' }, { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '10:08 AM' },
      { gid: '1208071392530748', name: 'Estimated time (Text)', type: 'text', text_value: '10 min' }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Open with copied time', 'desc', '1209100000000001', 'Raha', false, '2026-11-29T09:10:00Z', $2, $3, $4)`, [gid, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [gid]);
    const raha = await personId('Raha');
    const overview = (await req('admin', 'GET', '/overview?from=2026-11-29&to=2026-11-29')).text;
    const links = [...overview.matchAll(/class="chip fix" href="(\/review\?[^"]*only=fix)#issues"[^>]*>(\d+)</g)];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const page = (await req('admin', 'GET', (link[1] ?? '').replace(/&amp;/g, '&'))).text;
      expect(page).toContain('Showing only the tasks that need fixing');
      expect([...page.matchAll(/<tr data-task="(\d+)" class="warnrow">/g)].length).toBe(Number(link[2])); // the list is exactly what the number counted
    }
    // the open task waits for completion: information, never a mistake, and no chip for it on the overview
    expect(links.some((l) => (l[1] ?? '').includes(`person=${raha}&`))).toBe(false);
    const all = (await req('admin', 'GET', `/review?from=2026-11-29&to=2026-11-29&team=data&person=${raha}`)).text;
    const row = new RegExp(`data-task="${gid}"[\\s\\S]*?</tr>`).exec(all)?.[0] ?? '';
    expect(row).toContain('class="okrow"');
    expect(row).toContain('will be counted on the day it is completed');
    expect(row).not.toContain('assumed_unit'); // a bare number is minutes by the project's rule, not a guess
    await q("delete from time_records where source = 'demo' and task_gid = $1", [gid]);
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [gid]);
  });
});

describe('actual time against the Estimated time', () => {
  const mk = async (gid: string, total: string, est: string | null, notes = 'desc') => {
    const cf = [{ gid: '1220654123082988', name: 'total time', type: 'text', text_value: total }, { gid: '1208071392530748', name: 'Estimated time (Text)', type: 'text', text_value: est },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '10:00 AM' }, { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '11:30 AM' }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, $2, $3, '1209100000000002', 'Omar', true, '2026-11-24T10:00:00Z', '2026-11-24T10:00:00Z', $4, $5, $6)`, [gid, `Est ${gid}`, notes, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
  };
  const gids = ['1220990000000601', '1220990000000602', '1220990000000603', '1220990000000604', '1220990000000605'];
  it('over by more than a quarter (and more than 5 minutes) needs approval; less is fine; no estimate must be fixed; a zero is simply not done', async () => {
    await mk(gids[0] as string, '88 min', '1h'); // +47%: needs approval
    await mk(gids[1] as string, '70 min', '1h'); // +17%: fine
    await mk(gids[2] as string, '8', '5 min'); // +60% but 3 minutes: fine
    await mk(gids[3] as string, '30', null); // no estimate
    await mk(gids[4] as string, '0', null, ''); // recurring task not done today: nothing to report at all
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', gids);
    const omar = await personId('Omar');
    const review = (await req('admin', 'GET', `/review?from=2026-11-24&to=2026-11-24&team=data&person=${omar}`)).text;
    const row = (g: string) => new RegExp(`<tr data-task="${g}"[\\s\\S]*?</tr>`).exec(review)?.[0] ?? '';
    expect(row(gids[0] as string)).toContain('data-issue="over_estimate"');
    // the estimate has its own column, with by how much it was passed: 88 min against 1h = 28 min over (+47%)
    expect(row(gids[0] as string)).toMatch(/<td data-label="Estimated time" data-estimate-minutes="60" data-over-minutes="28">[\s\S]*?1h 00m[\s\S]*?\+0h 28m[\s\S]*?\+47%/);
    expect(row(gids[1] as string)).toContain('data-over-minutes="10"'); // ten minutes over, inside the allowance: shown, not flagged
    expect(row(gids[3] as string)).toContain('data-estimate-minutes=""'); // no estimate to compare with
    expect(row(gids[0] as string)).toContain('+47%');
    expect(row(gids[0] as string)).toContain('overrow');
    for (const g of [gids[1], gids[2]] as string[]) { expect(row(g)).not.toContain('over_estimate'); expect(row(g)).toContain('class="okrow"'); }
    expect(row(gids[3] as string)).toContain('data-issue="missing_estimate"');
    expect(row(gids[4] as string)).toContain('class="okrow"');
    expect(row(gids[4] as string)).toContain('data-issue="not_done"');
    for (const code of ['missing_estimate', 'missing_description', 'missing_start_end', 'completed_without_time', 'over_estimate']) expect(row(gids[4] as string)).not.toContain(code);
    // the team page: one red count for Omar that opens exactly that task; the day bar marks the block
    const day = (await req('admin', 'GET', '/team/data?date=2026-11-24')).text;
    const omarRow = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Omar<\/a>[\s\S]*?<\/tr>/.exec(day)?.[0] ?? '';
    expect(omarRow).toContain('data-over="1"');
    expect(omarRow).toMatch(/<rect class="v[^"]* over"/);
    const only = (await req('admin', 'GET', `/review?from=2026-11-24&to=2026-11-24&team=data&person=${omar}&only=approval`)).text;
    expect([...only.matchAll(/<tr data-task="(\d+)"/g)].map((m) => m[1])).toEqual([gids[0]]);
    // the task rows say it in words
    const person = (await req('admin', 'GET', `/team/data/person/${omar}?from=2026-11-24&to=2026-11-24`)).text;
    expect(new RegExp(`id="task-${gids[0]}"[\\s\\S]*?</article>`).exec(person)?.[0]).toContain('data-estimate="over"');
    expect(new RegExp(`id="task-${gids[1]}"[\\s\\S]*?</article>`).exec(person)?.[0]).toContain('data-estimate="slightly_over"');
    await q("delete from time_records where source = 'demo' and task_gid = any($1)", [gids]);
    await q("delete from asana_tasks where source = 'demo' and gid = any($1)", [gids]);
  });
});

describe('an admin adds a user with a first password', () => {
  const first = 'first-password-2026'; const own = 'my-own-secret-phrase';
  const signIn = async (email: string, password: string) => { const r = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email, password }) });
    return { status: r.status, sid: (r.headers.get('set-cookie') ?? '').split(';')[0]?.replace('sid=', '') ?? '', location: r.headers.get('location') }; };
  const get = (sid: string, path: string) => fetch(base + path, { redirect: 'manual', headers: { cookie: `lang=en; sid=${sid}` } });

  it('only an admin can, a short password is refused, and the password is never shown back', async () => {
    expect((await req('viewer', 'POST', '/settings/users', { name: 'New One', email: 'new.one@t.test', password: first })).status).toBe(403);
    expect((await req('admin', 'POST', '/settings/users', { name: 'New One', email: 'new.one@t.test', password: 'short' })).status).toBe(400);
    expect((await q("select 1 from users where email = 'new.one@t.test'")).length).toBe(0);
    const r = await req('admin', 'POST', '/settings/users', { name: 'New One', email: 'New.One@t.test', password: first, person_id: String(await personId('Mona')), team: 'data', role: 'viewer' });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain(first);
    expect(r.text).toContain('id="user-created"');
    expect(r.text).not.toContain('/invite/'); // a password was given, so no link is needed
    const u = (await q<{ name: string; must_change_password: boolean; has: boolean; person: string | null }>("select u.name, u.must_change_password, u.password_hash is not null as has, p.display_name as person from users u left join people p on p.id = u.person_id where u.email = 'new.one@t.test'"))[0];
    expect(u).toMatchObject({ name: 'New One', must_change_password: true, has: true, person: 'Mona' });
    expect((await q("select 1 from grants g join users u on u.id = g.user_id where u.email = 'new.one@t.test' and g.scope_type = 'team' and g.scope_id = 'data' and g.role = 'viewer'")).length).toBe(1);
  });

  it('the person signs in with it and must choose their own password before anything else', async () => {
    expect((await signIn('new.one@t.test', 'wrong-password-123')).status).toBe(401);
    const s1 = await signIn('new.one@t.test', first);
    expect(s1.status).toBe(303);
    for (const path of ['/', '/team/data', '/overview']) { const r = await get(s1.sid, path); expect(r.status).toBe(303); expect(r.headers.get('location')).toBe('/account/password'); }
    const page = await (await get(s1.sid, '/account/password')).text();
    expect(page).toContain('name="new_password"');
    const csrf = /name="_csrf" value="([0-9a-f]+)"/.exec(page)?.[1] ?? '';
    const change = (body: Record<string, string>) => fetch(`${base}/account/password`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `lang=en; sid=${s1.sid}` }, body: new URLSearchParams({ _csrf: csrf, ...body }) });
    expect((await change({ current_password: 'not-it-at-all-123', new_password: own })).status).toBe(400);
    expect((await change({ current_password: first, new_password: 'short' })).status).toBe(400);
    expect((await change({ current_password: first, new_password: first })).status).toBe(400); // must be a different one
    expect((await change({ current_password: first, new_password: own })).status).toBe(303);
    expect((await signIn('new.one@t.test', first)).status).toBe(401); // the first password no longer works
    const s2 = await signIn('new.one@t.test', own);
    expect((await get(s2.sid, '/team/data?date=2026-11-29')).status).toBe(200);
    expect((await q<{ m: boolean }>("select must_change_password m from users where email = 'new.one@t.test'"))[0]?.m).toBe(false);
  });

  it('an admin can set a new password for someone who forgot theirs; without a password a set-password link is made as before', async () => {
    const id = (await q<{ id: number }>("select id from users where email = 'new.one@t.test'"))[0]?.id as number;
    expect((await req('viewer', 'POST', '/settings/password', { user_id: String(id), password: 'another-first-2026' })).status).toBe(403);
    expect((await req('admin', 'POST', '/settings/password', { user_id: String(id), password: 'tiny' })).status).toBe(400);
    expect((await req('admin', 'POST', '/settings/password', { user_id: String(id), password: 'another-first-2026' })).status).toBe(200);
    expect((await signIn('new.one@t.test', own)).status).toBe(401);
    const s = await signIn('new.one@t.test', 'another-first-2026');
    expect((await get(s.sid, '/overview')).headers.get('location')).toBe('/account/password');
    const linked = await req('admin', 'POST', '/settings/users', { name: 'Link Only', email: 'link.only@t.test' });
    expect(linked.text).toContain('/invite/');
    await q("delete from users where email in ('new.one@t.test', 'link.only@t.test')");
  });
});

describe('accounts for the team and the personal view', () => {
  it('adding several e-mails at once creates an account only for people on the roster, linked to them, each with a set-password link', async () => {
    const r = await req('admin', 'POST', '/settings/users-bulk', { emails: 'Zeinab@t.test\n nour@t.test \nstranger.person@t.test\nnot-an-email\nadmin@t.test' });
    expect(r.status).toBe(200);
    const rows = await q<{ email: string; person: string | null; is_admin: boolean }>("select u.email, p.display_name as person, u.is_admin from users u left join people p on p.id = u.person_id where u.email in ('zeinab@t.test','nour@t.test','stranger.person@t.test','admin@t.test') order by u.email");
    expect(rows).toEqual([{ email: 'admin@t.test', person: null, is_admin: true }, { email: 'nour@t.test', person: 'Nour', is_admin: false }, { email: 'zeinab@t.test', person: 'Zeinab', is_admin: false }]);
    expect(r.text).toContain('id="bulk-result"');
    expect([...r.text.matchAll(/data-invite-for="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(['nour@t.test', 'zeinab@t.test']);
    expect([...r.text.matchAll(/<code class="copy">[^<]*\/invite\/[\w-]{20,}<\/code>/g)].length).toBe(2); // one link each, shown to the admin only
    expect(r.text).toContain('stranger.person@t.test'); // listed as skipped: nobody on the roster by that name
    expect(r.text).toContain('data-skipped="2"'); // the stranger and the non-e-mail; the existing admin account is left untouched, not skipped
    // doing it again changes nothing and creates no duplicates
    await req('admin', 'POST', '/settings/users-bulk', { emails: 'zeinab@t.test\nnour@t.test' });
    expect((await q<{ n: number }>("select count(*)::int n from users where email in ('zeinab@t.test','nour@t.test')"))[0]?.n).toBe(2);
    expect((await req('viewer', 'POST', '/settings/users-bulk', { emails: 'omar@t.test' })).status).toBe(403);
  });

  it('a team member signs in to their own page: their work and nobody else’s', async () => {
    await q('update users set password_hash = $1 where email = $2', [await hashPassword(PW), 'zeinab@t.test']);
    await loginAs('zeinab', 'zeinab@t.test');
    const zeinab = await personId('Zeinab'); const nour = await personId('Nour'); const raha = await personId('Raha');
    const home = await fetch(`${base}/`, { redirect: 'manual', headers: { cookie: `sid=${jar.zeinab}` } });
    expect(home.headers.get('location')).toBe(`/team/marketing/person/${zeinab}`);
    const mine = await req('zeinab', 'GET', `/team/marketing/person/${zeinab}?from=2026-11-29&to=2026-11-29`);
    expect(mine.status).toBe(200);
    expect(mine.text).toContain('article class="card task"'); // her own tasks, whatever project they are in
    expect(mine.text).toContain('id="timer-box"'); // and she can record her own work here
    for (const path of [`/team/marketing/person/${nour}`, `/team/data/person/${raha}`, '/team/marketing', '/overview', '/settings', '/export.csv?team=marketing']) expect((await req('zeinab', 'GET', path)).status).toBe(403);
    const ownTask = (await q<{ gid: string }>("select gid from asana_tasks where source = 'demo' and assignee_gid = '1209100000000004' and not deleted limit 1"))[0]?.gid;
    const othersTask = (await q<{ gid: string }>("select gid from asana_tasks where source = 'demo' and assignee_gid = '1209100000000001' and not deleted limit 1"))[0]?.gid;
    expect((await req('zeinab', 'GET', `/tasks/${ownTask}`)).status).toBe(200);
    expect((await req('zeinab', 'GET', `/tasks/${othersTask}`)).status).toBe(403);
    expect(mine.text).toContain(`href="/team/marketing/person/${zeinab}"`); // "My page" in the menu
    expect(mine.text).not.toContain('href="/overview"');
  });

  it('someone marked "sees every team" sees all of them but still decides only for the teams they lead', async () => {
    await q("update people set sees_all = true, approves_teams = '{technical}' where display_name = 'Ahmed'");
    await mkUser('ahmed@t.test', { person: 'Ahmed' }); await loginAs('ahmed', 'ahmed@t.test');
    for (const path of ['/overview', '/team/data?date=2026-11-29', '/team/marketing?date=2026-11-29', '/review?from=2026-11-29&to=2026-11-29&team=data']) expect((await req('ahmed', 'GET', path)).status).toBe(200);
    expect((await req('ahmed', 'GET', '/team/data?date=2026-11-29')).text).toContain('Raha');
    expect((await req('ahmed', 'GET', '/settings')).status).toBe(403); // not an admin
    const dataEntry = (await q<{ record_key: string }>("select r.record_key from time_records r join people p on p.asana_user_gid = r.person_gid where r.source = 'demo' and p.team_slug = 'data' and r.kind = 'asana_custom' limit 1"))[0]?.record_key;
    expect((await req('ahmed', 'POST', '/api/approvals', { record_key: dataEntry ?? '', decision: 'approved' })).status).toBe(403); // sees it, does not decide it
    await q("update people set sees_all = false, approves_teams = '{}' where display_name = 'Ahmed'");
  });
});

describe('editing the time and status of your own task in Asana', () => {
  const mine = '1220774158083277'; // Raha's: Total "1h 30m", 1:27 PM → 3:35 PM
  const fixtureTask = (_g: string) => (JSON.parse(readFileSync(path.join(process.env.ASANA_FIXTURES_DIR as string, 'asana.json'), 'utf8')) as { tasks: { gid: string; modified_at?: string; custom_fields: { gid: string; text_value?: string | null; enum_value?: { name?: string } | null }[] }[]; stories: Record<string, { resource_subtype: string; new_text_value?: string; created_by?: { name?: string } }[]> });
  const value = (g: string, field: string) => fixtureTask(g).tasks.find((t) => t.gid === g)?.custom_fields.find((f) => f.gid === field);
  const form = (over: Record<string, string>, key: string) => ({ key, total_time: '1h 30m', seen_total_time: '1h 30m', start_time: '1:27 PM', seen_start_time: '1:27 PM', end_time: '3:35 PM', seen_end_time: '3:35 PM',
    estimated_time: '1.5h', seen_estimated_time: '1.5h', status: 'Done', seen_status: 'Done', ...over });
  const edit = (who: string, g: string, body: Record<string, string>) => req(who, 'POST', `/api/tasks/${g}/fields`, body);
  const minutes = async () => (await q<{ m: number }>("select duration_minutes m from time_records where source = 'demo' and task_gid = $1 and kind = 'asana_custom' and is_current", [mine]))[0]?.m;

  it('is off until an admin switches it on, and is only ever for your own task', async () => {
    expect((await edit('raha', mine, form({ total_time: '1h 45m' }, 'off-1b'))).status).toBe(403); // the switch is off
    expect(value(mine, '1220654123082988')?.text_value).toBe('1h 30m');
    expect((await req('viewer', 'POST', '/settings/asana-writes', { enabled: '1' })).status).toBe(403); // only an admin flips it
    expect((await req('admin', 'POST', '/settings/asana-writes', { enabled: '1' })).status).toBe(303);
    expect((await edit('viewer', mine, form({ total_time: '1h 45m' }, 'v-1'))).status).toBe(403); // not their task
    expect((await edit('admin', mine, form({ total_time: '1h 45m' }, 'a-1'))).status).toBe(403); // not even an admin edits someone else's time
    const others = (await q<{ gid: string }>("select gid from asana_tasks where source = 'demo' and assignee_gid = '1209100000000002' and not deleted limit 1"))[0]?.gid as string;
    expect((await edit('raha', others, form({ total_time: '5' }, 'o-1'))).status).toBe(403);
    expect(value(mine, '1220654123082988')?.text_value).toBe('1h 30m');
  });

  it('writes only what changed, as typed, and the dashboard follows at once', async () => {
    const page = (await req('raha', 'GET', `/team/data/person/${await personId('Raha')}?from=2026-11-29&to=2026-11-29`)).text;
    expect(new RegExp(`id="task-${mine}"[\\s\\S]*?</article>`).exec(page)?.[0]).toContain(`action="/api/tasks/${mine}/fields"`); // the form is on her own page
    const before = fixtureTask(mine).stories[mine]?.length ?? 0;
    const r = await edit('raha', mine, form({ total_time: '1h 45m ', status: 'For Review' }, 'k-1'));
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toContain('edit=ok');
    expect(value(mine, '1220654123082988')?.text_value).toBe('1h 45m'); // trailing space trimmed, nothing else touched
    expect(value(mine, '1208086853596939')?.enum_value?.name).toBe('For Review');
    expect(value(mine, '1209261269888418')?.text_value).toBe('1:27 PM');
    expect((fixtureTask(mine).stories[mine]?.length ?? 0) - before).toBe(2); // Asana records one change per field
    expect(await minutes()).toBe(105);
    const log = await q<{ status: string; user_name: string; changes: Record<string, { from: string | null; to: string | null }> }>("select status, user_name, changes from asana_writes where task_gid = $1 order by id", [mine]);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ status: 'ok', user_name: 'raha', changes: { total_time: { from: '1h 30m', to: '1h 45m' }, status: { from: 'Done', to: 'For Review' } } });
    // the same form sent again (double click) is not written twice
    expect((await edit('raha', mine, form({ total_time: '1h 45m ', status: 'For Review' }, 'k-1'))).status).toBe(303);
    expect((fixtureTask(mine).stories[mine]?.length ?? 0) - before).toBe(2);
    expect((await q("select 1 from asana_writes where task_gid = $1", [mine]))).toHaveLength(1);
  });

  it('refuses values it cannot read, and never overwrites a change someone made in Asana meanwhile', async () => {
    const seen = { total_time: '1h 45m', seen_total_time: '1h 45m', status: 'For Review', seen_status: 'For Review' };
    const bad = await edit('raha', mine, form({ ...seen, total_time: 'soon' }, 'k-2'));
    expect(bad.status).toBe(400);
    expect((await edit('raha', mine, form({ ...seen, start_time: 'yesterday' }, 'k-3'))).status).toBe(400);
    expect((await edit('raha', mine, form({ ...seen, status: 'Whatever' }, 'k-4'))).status).toBe(400);
    expect(value(mine, '1220654123082988')?.text_value).toBe('1h 45m');
    // a reviewer corrects the Total in Asana after the form was opened
    const file = path.join(process.env.ASANA_FIXTURES_DIR as string, 'asana.json'); const doc = JSON.parse(readFileSync(file, 'utf8'));
    doc.tasks.find((t: { gid: string }) => t.gid === mine).custom_fields.find((f: { gid: string }) => f.gid === '1220654123082988').text_value = '2h';
    writeFileSync(file, JSON.stringify(doc));
    const conflict = await edit('raha', mine, form({ ...seen, total_time: '1h 50m' }, 'k-5'));
    expect(conflict.status).toBe(409);
    expect(value(mine, '1220654123082988')?.text_value).toBe('2h'); // left as the reviewer set it
    expect((await q<{ status: string }>("select status from asana_writes where idempotency_key = 'k-5'"))[0]?.status).toBe('conflict');
    // nothing changed -> nothing sent
    const none = await edit('raha', mine, form({ total_time: '2h', seen_total_time: '2h', status: 'For Review', seen_status: 'For Review' }, 'k-6'));
    expect(none.headers.get('location')).toContain('edit=nochange');
    await req('admin', 'POST', '/settings/asana-writes', { enabled: '0' });
    expect((await edit('raha', mine, form({ total_time: '3h', seen_total_time: '2h', status: 'For Review', seen_status: 'For Review' }, 'k-7'))).status).toBe(403);
  });
});

describe('a lead counts a different time than the one typed in Asana', () => {
  const rec = async (key: string) => (await q<{ m: number; countable: boolean; start_at: Date | null; end_at: Date | null; details: Record<string, unknown>; raw_total: string }>('select duration_minutes as m, countable, start_at, end_at, details, raw_total from time_records where source = $1 and record_key = $2', ['demo', key]))[0];
  let key = ''; let gid = ''; let orig = 0; let day = ''; let ownerName = ''; let ownerId = 0; let team = '';
  const decide = (who: string, body: Record<string, string>) => req(who, 'POST', '/api/approvals', { record_key: key, ...body });
  it('only those who decide for the team may adjust; the time must make sense', async () => {
    // an entry with a Start and End, at least an hour long, of someone on a team
    const pick = (await q<{ record_key: string; task_gid: string; m: number; d: string; name: string; id: number; team: string }>(`select r.record_key, r.task_gid, r.duration_minutes as m, r.work_date::text as d, p.display_name as name, p.id, p.team_slug as team
      from time_records r join people p on p.asana_user_gid = r.person_gid where r.source = 'demo' and r.kind = 'asana_custom' and r.countable and r.is_current and r.start_at is not null and r.end_at is not null
        and r.duration_minutes >= 60 and r.end_at - r.start_at >= r.duration_minutes * interval '1 minute' and p.team_slug = 'data' and not (r.details ? 'approval') order by r.duration_minutes desc limit 1`))[0];
    expect(pick).toBeTruthy();
    ({ record_key: key, task_gid: gid, m: orig, d: day, name: ownerName, id: ownerId, team } = pick as NonNullable<typeof pick>);
    expect((await decide('viewer', { decision: 'adjusted', minutes: '30' })).status).toBe(403);
    for (const bad of ['', 'abc', '0', '2000']) expect((await decide('admin', { decision: 'adjusted', minutes: bad })).status).toBe(400);
    expect((await rec(key))?.m).toBe(orig); // nothing changed
  });
  it('the adjusted time is what counts, from the same Start; Asana\'s values are kept beside it', async () => {
    const before = await rec(key);
    expect((await decide('admin', { decision: 'adjusted', minutes: '45m', note: 'part of it was a meeting' })).status).toBe(303);
    const r = await rec(key);
    expect(r).toMatchObject({ m: 45, countable: true, raw_total: before?.raw_total });
    expect(r?.details).toMatchObject({ originalMinutes: orig, approval: { decision: 'adjusted', minutes: 45, by: 'admin' } });
    expect(r?.start_at?.getTime()).toBe(before?.start_at?.getTime());
    expect(r?.end_at?.getTime()).toBe((before?.start_at?.getTime() as number) + 45 * 60000); // "2:00 → 2:45", not the typed End
    expect((await q<{ adjusted_minutes: number; minutes: number }>("select adjusted_minutes, minutes from approvals where record_key = $1 order by id desc limit 1", [key]))[0]).toEqual({ adjusted_minutes: 45, minutes: orig });
    // it is a decision like any other: listed, not flagged, and it survives a rebuild of the records
    const { reprocess } = await import('../src/asana/sync.js'); await reprocess('demo', [gid]);
    expect((await rec(key))?.m).toBe(45);
    const review = (await req('admin', 'GET', `/review?from=${day}&to=${day}&team=${team}&person=${ownerId}`)).text;
    const row = new RegExp(`<tr data-task="${gid}"[\\s\\S]*?</tr>`).exec(review)?.[0] ?? '';
    expect(row).toContain('data-approval="adjusted"');
    expect(row).toContain(`data-original-minutes="${orig}"`);
    expect(row).toContain('part of it was a meeting');
  });
  it('can be adjusted again or rejected, always from the time as typed; undo puts Asana\'s time back', async () => {
    expect((await decide('admin', { decision: 'adjusted', minutes: '1h' })).status).toBe(303);
    expect(await rec(key)).toMatchObject({ m: 60, details: { originalMinutes: orig } });
    expect((await decide('admin', { decision: 'rejected' })).status).toBe(303);
    expect(await rec(key)).toMatchObject({ countable: false });
    expect((await decide('admin', { decision: 'adjusted', minutes: '50' })).status).toBe(303);
    expect(await rec(key)).toMatchObject({ m: 50, countable: true });
  });
  it('every counted entry has a pencil for those who decide — also one already approved — on Data Review and on the person\'s page', async () => {
    expect((await decide('admin', { decision: 'approved' })).status).toBe(303);
    const review = (await req('admin', 'GET', `/review?from=${day}&to=${day}&team=${team}&person=${ownerId}`)).text;
    const row = new RegExp(`<tr data-task="${gid}"[\\s\\S]*?</tr>`).exec(review)?.[0] ?? '';
    expect(row).toContain('data-approval="approved"');
    expect(row).toMatch(/<details class="more-decide pencil"[\s\S]*?name="decision" value="adjusted"/); // approved, and still adjustable
    expect((await decide('admin', { decision: 'reset' })).status).toBe(303);
    const pencilFor = async (who: string) => new RegExp(`<tr[^>]*data-record="${key}"[\\s\\S]*?</tr>`).exec((await req(who, 'GET', `/team/${team}/person/${ownerId}?from=${day}&to=${day}`)).text)?.[0] ?? '';
    const lead = await pencilFor('admin');
    expect(lead).toMatch(/<details class="more-decide pencil"[\s\S]*?action="\/api\/approvals"[\s\S]*?name="decision" value="adjusted"[\s\S]*?name="decision" value="rejected"/);
    expect(lead).toContain(`name="record_key" value="${key}"`);
    expect(await pencilFor('viewer')).not.toContain('more-decide'); // may look at the team, may not decide
    // and it works from there: back to the same page
    const r = await req('admin', 'POST', '/api/approvals', { record_key: key, decision: 'adjusted', minutes: '55', back: `/team/${team}/person/${ownerId}?from=${day}&to=${day}` });
    expect(r.status).toBe(303); expect(r.headers.get('location')).toBe(`/team/${team}/person/${ownerId}?from=${day}&to=${day}`);
    expect((await rec(key))?.m).toBe(55);
    expect((await decide('admin', { decision: 'adjusted', minutes: '50' })).status).toBe(303); // as the next test expects
  });
  it('the person whose time it is sees their own page as they logged it; their team\'s lead sees what is counted', async () => {
    await mkUser('member@t.test', { person: ownerName }); // their own account: their own page, no team
    await loginAs('member', 'member@t.test');
    const worked = async (who: string) => { const page = (await req(who, 'GET', `/team/${team}/person/${ownerId}?from=${day}&to=${day}`)); expect(page.status).toBe(200);
      const m = /data-label="Worked" class="rec">(\d+)h (\d+)m/.exec(page.text); return { minutes: Number(m?.[1]) * 60 + Number(m?.[2]), text: page.text }; };
    const lead = await worked('admin'); const own = await worked('member');
    expect(own.minutes - lead.minutes).toBe(orig - 50);
    expect(own.text).not.toContain('Adjusted by');
    expect(lead.text).toContain('Adjusted by');
    const task = (await req('member', 'GET', `/tasks/${gid}`)).text;
    expect(task).not.toContain('originalMinutes'); expect(task).not.toContain('Adjusted by');
    expect((await req('admin', 'GET', `/tasks/${gid}`)).text).toContain('Adjusted by');
    // undo: back to what Asana says, for everyone
    expect((await decide('admin', { decision: 'reset' })).status).toBe(303);
    const back = await rec(key);
    expect(back?.m).toBe(orig); expect(back?.details.originalMinutes).toBeUndefined(); expect(back?.details.approval).toBeUndefined();
    expect((await worked('admin')).minutes).toBe(own.minutes);
  });
});

describe('a task ticked complete just after midnight', () => {
  it('counts as completed on the day its time is counted (the evening before), not on the new day', async () => {
    const tz = ((await q1<{ value: { timezone: string } }>("select value from settings where key = 'schedule'"))?.value.timezone) ?? DEFAULT_SCHEDULE.timezone;
    const raha = await personId('Raha');
    const done = async (day: string) => Number(new RegExp(`<tr data-person="${raha}"[\\s\\S]*?data-tip="Tasks worked on / Tasks completed">\\d+ / (\\d+)<`).exec((await req('admin', 'GET', `/team/data?date=${day}`)).text)?.[1] ?? NaN);
    const before = [await done('2026-11-25'), await done('2026-11-26')];
    expect(before.every(Number.isInteger)).toBe(true);
    // worked 8:00 → 8:20 PM on Wednesday the 25th, ticked complete at 12:02 AM on the 26th
    const midnight = zonedToUtc('2026-11-26', 2, tz);
    const gid = '1220990000000777';
    const cf = [{ gid: '1220654123082988', name: 'total time', type: 'text', text_value: '20 mins', display_value: '20 mins' },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '8:00 PM' }, { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '8:20 PM' },
      { gid: '1208071392530748', name: 'Estimated time (Text)', type: 'text', text_value: '20 min' }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Closed after midnight', 'desc', '1209100000000001', 'Raha', true, $5, $5, $2, $3, $4)`, [gid, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738'], new Date(midnight)]);
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [gid]);
    expect((await q<{ d: string }>("select work_date::text as d from time_records where source = 'demo' and task_gid = $1 and countable", [gid])).map((x) => x.d)).toEqual(['2026-11-25']);
    expect([await done('2026-11-25'), await done('2026-11-26')]).toEqual([(before[0] as number) + 1, before[1]]);
    // more generally a finished task belongs to the day its work is counted on: time typed on the 24th, ticked on the 27th
    const later = '1220990000000778';
    const b2 = [await done('2026-11-24'), await done('2026-11-27')];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Closed days later', 'desc', '1209100000000001', 'Raha', true, '2026-11-27T10:00:00Z', '2026-11-27T10:00:00Z', $2, $3, $4)`, [later, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
    await q(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ('demo', 'fs-later-1', $1, '1220654123082988', '1209100000000001', 'Raha', '2026-11-24T17:30:00Z', '20 mins')`, [later]);
    await reprocess('demo', [later]);
    expect((await q<{ d: string }>("select work_date::text as d from time_records where source = 'demo' and task_gid = $1 and countable", [later])).map((x) => x.d)).toEqual(['2026-11-24']);
    expect([await done('2026-11-24'), await done('2026-11-27')]).toEqual([(b2[0] as number) + 1, b2[1]]);
    await q("delete from field_stories where gid = 'fs-later-1'"); await q("delete from time_records where task_gid = $1", [later]); await q("delete from asana_tasks where gid = $1", [later]);
    // over the two days together it is still one completed task
    const range = (await req('admin', 'GET', '/team/data?from=2026-11-25&to=2026-11-26')).text;
    expect(range).toContain('Closed after midnight');
    await q("delete from time_records where task_gid = $1", [gid]); await q("delete from asana_tasks where gid = $1", [gid]);
    // a finished task with no time counted is on its due date, not on the day it was ticked
    const nothing = '1220990000000779';
    const b3 = [await done('2026-11-23'), await done('2026-11-27')];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, due_on, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'No time, ticked later', 'desc', '1209100000000001', 'Raha', true, '2026-11-27T10:00:00Z', '2026-11-27T10:00:00Z', '2026-11-23', '[]', $2, $3)`, [nothing, JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }]), ['1203264719876738']]);
    expect([await done('2026-11-23'), await done('2026-11-27')]).toEqual([(b3[0] as number) + 1, b3[1]]);
    await q("delete from asana_tasks where gid = $1", [nothing]);
  });
});

describe('idle time and counted / not counted, per person', () => {
  const range = 'from=2026-11-23&to=2026-11-30';
  const rowsOf = (html: string) => [...html.matchAll(/<tr data-person="(\d+)"[\s\S]*?<\/tr>/g)].map((m) => ({ id: Number(m[1]), html: m[0] }));
  const num = (html: string, attr: string) => Number(new RegExp(`${attr}="(\\d+)"`).exec(html)?.[1] ?? NaN);
  it('the team page shows each person\'s idle time: the day\'s total, and it shrinks by exactly a recorded break', async () => {
    const day = '2026-11-25'; const omar = await personId('Omar');
    const idle = async () => num(rowsOf((await req('admin', 'GET', `/team/data?date=${day}`)).text).find((r) => r.id === omar)?.html ?? '', 'data-idle-total');
    const before = await idle();
    expect(before).toBeGreaterThan(0); // nothing of his is recorded all day that Wednesday
    expect(before).toBeLessThanOrEqual(540);
    expect((await req('admin', 'POST', '/api/breaks', { person_id: String(omar), date: day, start: '13:00', end: '13:45' })).status).toBe(303);
    expect(await idle()).toBe(before - 45);
    await q('delete from breaks');
    const team = (await req('admin', 'GET', `/team/data?date=${day}`)).text;
    expect(team).toContain('id="kpi-idle"');
    expect(team).not.toContain('No data\n'); // a gap in the shift is called idle now
  });
  it('says how many of a person\'s tasks are counted and how many are not, and the count opens exactly those', async () => {
    const team = (await req('admin', 'GET', `/team/data?${range}`)).text;
    const rows = rowsOf(team).map((r) => ({ id: r.id, counted: num(r.html, 'data-counted'), not: num(r.html, 'data-not-counted'), html: r.html }));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => Number.isInteger(r.counted) && Number.isInteger(r.not))).toBe(true);
    expect(rows.reduce((a, r) => a + r.counted, 0)).toBeGreaterThan(0);
    const withProblem = rows.filter((r) => r.not > 0);
    expect(withProblem.length).toBeGreaterThan(0); // the fixture has tasks with a blank or unreadable Total
    for (const r of withProblem) {
      expect(r.html).toContain(`href="/review?${range.replace('&', '&amp;')}&amp;team=data&amp;person=${r.id}&amp;only=notcounted#issues"`);
      const page = (await req('admin', 'GET', `/review?${range}&team=data&person=${r.id}&only=notcounted`)).text;
      const listed = [...page.matchAll(/<tr data-task="\d+"[^>]*>\s*<td[^>]*>/g)];
      expect(listed.length).toBe(r.not);
      expect(listed.every((m) => m[0].includes('data-counted="0"'))).toBe(true);
    }
    // the same figures for the project manager, on the Project Management page
    const pm = (await req('admin', 'GET', `/pm?${range}`)).text;
    for (const r of rows) expect(pm).toContain(`data-pm-person="${r.id}" data-counted="${r.counted}" data-not-counted="${r.not}"`);
  });
});

describe('project management: what waits in "For Review"', () => {
  it('counts the tasks in each team board\'s For Review section, per team, with who they belong to', async () => {
    const page = (await req('admin', 'GET', '/pm')).text;
    const count = (team: string) => new RegExp(`data-review-team="${team}" data-count="(\\d+)"`).exec(page)?.[1];
    expect([count('data'), count('technical'), count('marketing')]).toEqual(['2', '1', '0']);
    expect(page).toContain('data-review-total="3"');
    expect(page).toContain('Raha | Weekly Report'); expect(page).toContain('Mona | Dashboard QA'); expect(page).toContain('API rate limit fix');
    expect(page).toContain('href="/tasks/1220774158083277"');
    expect(page).toContain('Project Management');
    expect((await req('admin', 'GET', '/overview')).text).toContain('href="/pm"'); // in the menu
  });
  it('shows a team only to those who may see that team', async () => {
    const page = (await req('viewer', 'GET', '/pm')).text; // may see Data only
    expect(page).toContain('data-review-team="data" data-count="2"');
    expect(page).not.toContain('data-review-team="technical"');
    expect(page).not.toContain('API rate limit fix');
    expect((await req('yammak', 'GET', '/pm')).status).toBe(403); // one project, no team
  });
});

describe('breaks', () => {
  const day = '2026-11-24';
  const add = (who: string, body: Record<string, string>) => req(who, 'POST', '/api/breaks', body);
  it('are recorded by an admin, the team lead or a team editor — nobody else — and must make sense', async () => {
    const zeinab = await personId('Zeinab');
    expect((await req('viewer', 'GET', '/breaks')).status).toBe(403);
    expect((await add('viewer', { person_id: String(zeinab), date: day, start: '10:00', end: '11:00' })).status).toBe(403);
    expect((await add('raha', { person_id: String(zeinab), date: day, start: '10:00', end: '11:00' })).status).toBe(403);
    expect((await add('mkt', { person_id: String(zeinab), date: day, start: '11:00', end: '10:00' })).status).toBe(400); // ends before it starts
    expect((await add('mkt', { person_id: String(zeinab), date: day, start: '08:00', end: '20:30' })).status).toBe(400); // not a break
    expect((await add('mkt', { person_id: String(zeinab), date: day, start: '10:00', end: '11:00', note: 'breakfast' })).status).toBe(303);
    expect((await add('admin', { person_id: String(zeinab), date: day, start: '15:30', end: '15:45' })).status).toBe(303);
    expect((await add('admin', { person_id: String(zeinab), date: '2026-11-25', start: '10:05', end: '10:35' })).status).toBe(303);
    expect((await q("select 1 from breaks where person_id = $1", [zeinab])).length).toBe(3);
  });
  it('show in purple on the day, with their times, and the Breaks page says how often, how long and when', async () => {
    const zeinab = await personId('Zeinab');
    const team = (await req('admin', 'GET', `/team/marketing?date=${day}`)).text;
    const row = new RegExp(`<tr data-person="${zeinab}"[\\s\\S]*?</tr>`).exec(team)?.[0] ?? '';
    expect([...row.matchAll(/<rect class="brk(?: bad)?"[^>]*data-tip="([^"]*)"/g)].map((m) => m[1]?.replace(/\n/g, ' | '))).toEqual(['Break | 10:00 AM–11:00 AM · 1h 00m', 'Break | 3:30 PM–3:45 PM · 0h 15m | ⚠ over the 1h 00m a day: 1h 15m']);
    expect(row).toContain('data-breaks="2"');
    expect(row).toContain('data-break-over="15"'); // the hour a day, passed by a quarter
    expect(team).toContain('class="lk"'); // the purple legend entry
    const page = (await req('admin', 'GET', `/breaks?from=${day}&to=2026-11-25`)).text;
    const summary = new RegExp(`<tr data-break-person="${zeinab}"[\\s\\S]*?</tr>`).exec(page)?.[0] ?? '';
    expect(summary).toContain('data-count="3"');
    expect(summary).toContain('1h 45m'); // 60 + 15 + 30
    expect(summary).toContain('data-days="2"');
    expect(summary).toContain('10:00 AM'); // the usual time: two of the three start around ten
    expect(summary).toContain('data-repeats="1"');
    expect(summary).toContain('data-violations="1"'); // one day over the hour
    expect([...page.matchAll(/<tr data-break="\d+"/g)].length).toBe(3);
    expect(page).toContain('breakfast');
    expect((await req('mkt', 'GET', '/breaks')).status).toBe(200); // the team's editor has the page too
  });
  it('a break before 10:00 AM, or a return after 4:05 PM, is still recorded — and marked as outside the rules', async () => {
    const zeinab = await personId('Zeinab');
    expect((await add('admin', { person_id: String(zeinab), date: '2026-11-26', start: '09:30', end: '09:45' })).status).toBe(303);
    expect((await add('admin', { person_id: String(zeinab), date: '2026-11-26', start: '16:00', end: '16:10' })).status).toBe(303);
    const team = (await req('admin', 'GET', '/team/marketing?date=2026-11-26')).text;
    const row = new RegExp(`<tr data-person="${zeinab}"[\\s\\S]*?</tr>`).exec(team)?.[0] ?? '';
    expect([...row.matchAll(/<rect class="brk bad"[^>]*data-tip="([^"]*)"/g)].map((m) => m[1]?.replace(/\n/g, ' | '))).toEqual(['Break | 9:30 AM–9:45 AM · 0h 15m | ⚠ before 10:00 AM', 'Break | 4:00 PM–4:10 PM · 0h 10m | ⚠ back after 4:05 PM']);
    expect(row).toContain('data-break-flags="early,late"');
    expect(row).toContain('data-break-over="0"');
    const page = (await req('admin', 'GET', '/breaks?from=2026-11-24&to=2026-11-26')).text;
    expect(new RegExp(`<tr data-break-person="${zeinab}"[\\s\\S]*?</tr>`).exec(page)?.[0]).toContain('data-violations="3"'); // a day over the hour, one early, one late
    expect([...page.matchAll(/<tr data-break="\d+" data-flags="([^"]*)"/g)].map((m) => m[1]).sort()).toEqual(['', '', 'early', 'late', 'over']);
    expect(page).toContain('10:00 AM'); expect(page).toContain('4:05 PM'); // the rule is spelled out on the page
    // the three figures of the rule are in Settings
    const settings = (await req('admin', 'GET', '/settings')).text;
    for (const f of ['breakAllowance', 'breakNotBefore', 'breakBackBy']) expect(settings).toContain(`name="${f}"`);
  });
  it('can be removed by those who may record them', async () => {
    const id = (await q<{ id: number }>("select id from breaks where note = 'breakfast'"))[0]?.id as number;
    expect((await req('viewer', 'POST', `/api/breaks/${id}/delete`, {})).status).toBe(403);
    expect((await req('mkt', 'POST', `/api/breaks/${id}/delete`, {})).status).toBe(303);
    expect((await q("select 1 from breaks")).length).toBe(4);
    await q('delete from breaks');
  });
});

describe('a day of leave', () => {
  const day = '2026-11-25'; // a Wednesday
  const tile = (html: string, id: string) => /<small>[^<]*<\/small><b>[^<]*<\/b><small>([^<]*)<\/small>/.exec(new RegExp(`id="${id}"[\\s\\S]*?</div>`).exec(html)?.[0] ?? '')?.[1] ?? '';
  it('is recorded by an admin or the team lead, takes the person out of the day’s figures, and shows on the day', async () => {
    const nour = await personId('Nour');
    const before = (await req('admin', 'GET', `/team/marketing?date=${day}`)).text;
    const hours = (html: string) => Number(/(\d+)h/.exec(tile(html, 'kpi-of-target'))?.[1] ?? -1);
    const teamTarget = hours(before); // 8 h for every member of the team
    expect(teamTarget).toBeGreaterThanOrEqual(16);
    expect((await req('viewer', 'POST', '/api/leave', { person_id: String(nour), date: day, on: '1' })).status).toBe(403);
    expect((await req('raha', 'POST', '/api/leave', { person_id: String(nour), date: day, on: '1' })).status).toBe(403);
    expect((await req('admin', 'POST', '/api/leave', { person_id: String(nour), date: 'soon', on: '1' })).status).toBe(400);
    expect((await req('mkt', 'POST', '/api/leave', { person_id: String(nour), date: day, on: '1', note: 'annual' })).status).toBe(303); // the team's editor
    const after = (await req('admin', 'GET', `/team/marketing?date=${day}`)).text;
    expect(hours(after)).toBe(teamTarget - 8); // Nour is not expected to work that day
    const row = new RegExp(`<tr data-person="${nour}"[\\s\\S]*?</tr>`).exec(after)?.[0] ?? '';
    expect(row).toContain('data-leave="1"');
    expect(row).toContain('On leave');
    expect(row).not.toContain('Left: 8h 00m');
    // the overview and the review follow
    expect(new RegExp(`data-person="${nour}"[\\s\\S]*?</tr>`).exec((await req('admin', 'GET', `/overview?from=${day}&to=${day}`)).text)?.[0]).toContain('On leave');
    expect((await req('admin', 'GET', `/review?from=${day}&to=${day}&team=marketing`)).text).not.toMatch(new RegExp(`person/${nour}\\?from=${day}`)); // no "below expected" line for a day off
    // over a period the day is simply not part of the target
    expect(new RegExp(`<tr data-person="${nour}"[\\s\\S]*?</tr>`).exec((await req('admin', 'GET', `/team/marketing?from=2026-11-24&to=${day}`)).text)?.[0]).toContain('8h 00m');
    expect((await q<{ note: string; recorded_by_name: string }>("select note, recorded_by_name from leave_days where person_id = $1", [nour]))[0]).toMatchObject({ note: 'annual', recorded_by_name: 'mkt' });
  });
  it('can be taken back', async () => {
    const nour = await personId('Nour');
    expect((await req('mkt', 'POST', '/api/leave', { person_id: String(nour), date: day, on: '0' })).status).toBe(303);
    const page = (await req('admin', 'GET', `/team/marketing?date=${day}`)).text;
    expect(Number(/(\d+)h/.exec(tile(page, 'kpi-of-target'))?.[1])).toBeGreaterThanOrEqual(16);
    expect(new RegExp(`<tr data-person="${nour}"[\\s\\S]*?</tr>`).exec(page)?.[0]).toContain('data-leave="0"');
  });
});

describe('approvals', () => {
  const over = '1220990000000701'; const bare = '1220990000000702'; const techTask = '1220990000000703';
  const key = (g: string) => `custom:${g}`;
  const ins = async (gid: string, owner: [string, string], project: string, total: string, est: string | null, notes: string) => {
    const cf = [{ gid: '1220654123082988', name: 'total time', type: 'text', text_value: total }, { gid: '1208071392530748', name: 'Estimated time (Text)', type: 'text', text_value: est },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '10:00 AM' }, { gid: '1220662028593887', name: 'End time', type: 'text', text_value: '11:40 AM' }];
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, completed_at, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, $2, $3, $4, $5, true, '2026-11-23T10:00:00Z', '2026-11-23T10:00:00Z', $6, $7, $8)`, [gid, `Appr ${gid}`, notes, owner[0], owner[1], JSON.stringify(cf), JSON.stringify([{ project: { gid: project } }]), [project]]);
  };
  const minutesOn = async (name: string) => (await q<{ m: number }>("select coalesce(sum(r.duration_minutes) filter (where r.countable), 0)::int m from time_records r join people p on p.asana_user_gid = r.person_gid where r.source = 'demo' and p.display_name = $1 and r.work_date = '2026-11-23'", [name]))[0]?.m;
  const decide = (who: string, g: string, decision: string, note = '') => req(who, 'POST', '/api/approvals', { record_key: key(g), decision, note });
  const reviewRow = async (who: string, g: string, team: string) => new RegExp(`<tr data-task="${g}"[\\s\\S]*?</tr>`).exec((await req(who, 'GET', `/review?from=2026-11-23&to=2026-11-23&team=${team}`)).text)?.[0] ?? '';

  it('a team lead decides for the teams they lead, nobody else can', async () => {
    await ins(over, ['1209100000000002', 'Omar'], '1203264719876738', '100 min', '1h', 'desc'); // +67% over: needs approval
    await ins(bare, ['1209100000000002', 'Omar'], '1203264719876738', '30', '30 min', ''); // no description: needs fixing
    await ins(techTask, ['1209100000000005', 'Islam'], '1209999000000002', '90', '30 min', 'desc');
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [over, bare, techTask]);
    // Islam leads Technical only; Mona leads every team
    await q("update people set approves_teams = '{technical}' where display_name = 'Islam'");
    await q("update people set approves_teams = '{marketing,technical,data}' where display_name = 'Mona'");
    await mkUser('islam@t.test', { person: 'Islam' }); await mkUser('mona@t.test', { person: 'Mona' });
    await loginAs('islam', 'islam@t.test'); await loginAs('mona', 'mona@t.test');

    expect(await reviewRow('mona', over, 'data')).toContain('name="decision" value="approved"'); // buttons for the lead
    expect(await reviewRow('viewer', over, 'data')).not.toContain('name="decision"'); // none for a viewer
    expect((await decide('viewer', over, 'approved')).status).toBe(403);
    expect((await decide('raha', over, 'approved')).status).toBe(403);
    expect((await decide('islam', over, 'approved')).status).toBe(403); // not his team
    expect((await decide('islam', techTask, 'approved')).status).toBe(303); // his team
    expect((await req('islam', 'GET', '/team/technical?date=2026-11-23')).status).toBe(200); // a lead can see the team he leads
    expect((await req('islam', 'GET', '/team/data?date=2026-11-23')).status).toBe(403);
    expect((await decide('mona', 'custom:nope', 'approved')).status).toBe(404);
    expect((await decide('mona', over, 'maybe')).status).toBe(400);
  });

  it('approved time counts and stops being flagged; rejected time is not counted, and stays so after reprocessing', async () => {
    expect(await minutesOn('Omar')).toBe(130);
    expect(await reviewRow('admin', over, 'data')).toContain('data-issue="over_estimate"');
    expect((await decide('mona', over, 'approved', 'client asked for more')).status).toBe(303);
    const approved = await reviewRow('admin', over, 'data');
    expect(approved).toContain('data-approval="approved"');
    expect(approved).toContain('Approved by mona'); // who decided is shown (the test user is named after its e-mail)
    expect(approved).not.toContain('data-issue="over_estimate"');
    expect(approved).toContain('class="okrow"');
    expect(await minutesOn('Omar')).toBe(130);

    expect((await decide('mona', bare, 'rejected', 'no description')).status).toBe(303);
    expect(await minutesOn('Omar')).toBe(100); // the 30 minutes are gone
    const rejected = await reviewRow('admin', bare, 'data');
    expect(rejected).toContain('data-approval="rejected"');
    expect(rejected).not.toContain('missing_description');
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', null);
    expect(await minutesOn('Omar')).toBe(100);
    expect((await q<{ reason_code: string; countable: boolean }>("select reason_code, countable from time_records where source = 'demo' and record_key = $1", [key(bare)]))[0]).toMatchObject({ reason_code: 'rejected', countable: false });
    const day = (await req('admin', 'GET', '/team/data?date=2026-11-23')).text;
    expect(/data-person="\d+">\s*<td data-label="Person"><a[^>]*>Omar<\/a>[\s\S]*?<\/tr>/.exec(day)?.[0]).toContain('data-over="0"'); // approved: no longer an alarm
  });

  it('a flagged task can be skipped: it leaves the "needs fixing" count and list, nothing about its time changes, and it comes back if the task changes', async () => {
    const empty = '1220990000000704'; // completed with no Total at all: nothing to approve or reject
    await ins(empty, ['1209100000000002', 'Omar'], '1203264719876738', '', '30 min', 'desc');
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [empty]);
    const omar = await personId('Omar');
    const count = async () => Number(/class="chip fix" href="[^"]*person=\d+&only=fix#issues"[^>]*>(\d+)</.exec(new RegExp(`data-person="${omar}"[\\s\\S]*?</tr>`).exec((await req('admin', 'GET', '/overview?from=2026-11-23&to=2026-11-23')).text)?.[0] ?? '')?.[1] ?? 0);
    const before = await count();
    const row = await reviewRow('mona', empty, 'data');
    expect(row).toContain('data-issue="missing_total"');
    expect(row).toContain('name="decision" value="skipped"'); // a lead gets a Skip button on it
    expect(row).not.toContain('name="decision" value="approved"'); // there is no time to approve
    expect((await decide('viewer', empty, 'skipped')).status).toBe(403);
    expect((await decide('mona', empty, 'skipped', 'old task')).status).toBe(303);
    expect(await count()).toBe(before - 1);
    const skipped = await reviewRow('admin', empty, 'data');
    expect(skipped).toContain('data-approval="skipped"');
    expect(skipped).toContain('class="okrow"');
    expect(skipped).not.toContain('missing_total');
    expect((await req('admin', 'GET', `/review?from=2026-11-23&to=2026-11-23&team=data&person=${omar}&only=fix`)).text).not.toContain(`data-task="${empty}"`);
    expect((await q<{ countable: boolean }>("select countable from time_records where source = 'demo' and task_gid = $1", [empty]))[0]?.countable).toBe(false); // still not counted
    // the owner then types a Total: the skip was about the empty one, so the task is looked at afresh
    await q(`update asana_tasks set custom_fields = jsonb_set(custom_fields, '{0,text_value}', '"500 min"') where source = 'demo' and gid = $1`, [empty]);
    await reprocess('demo', [empty]);
    expect(await reviewRow('admin', empty, 'data')).not.toContain('data-approval="skipped"');
    // several at once, from the filtered list
    await q(`update asana_tasks set custom_fields = jsonb_set(custom_fields, '{0,text_value}', 'null') where source = 'demo' and gid = $1`, [empty]);
    await reprocess('demo', [empty]);
    const list = (await req('mona', 'GET', `/review?from=2026-11-23&to=2026-11-23&team=data&person=${omar}&only=fix`)).text;
    const keys = /name="record_keys" value="([^"]+)"/.exec(list)?.[1] ?? '';
    expect(keys.split(',')).toContain(key(empty));
    expect((await req('viewer', 'POST', '/api/approvals/bulk', { record_keys: keys, decision: 'skipped' })).status).toBe(403);
    expect((await req('mona', 'POST', '/api/approvals/bulk', { record_keys: keys, decision: 'approved' })).status).toBe(400); // only skipping is done in bulk
    expect((await req('mona', 'POST', '/api/approvals/bulk', { record_keys: keys, decision: 'skipped' })).status).toBe(303);
    expect(await count()).toBe(0);
    await q("delete from approvals where source = 'demo' and decision = 'skipped'");
    await q("delete from time_records where source = 'demo' and task_gid = $1", [empty]);
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [empty]);
    await reprocess('demo', [over, bare, techTask]);
  });

  it('a decision can be undone, every decision is kept, and a changed time in Asana makes it pending again', async () => {
    expect((await decide('mona', bare, 'reset')).status).toBe(303);
    expect(await minutesOn('Omar')).toBe(130);
    expect(await reviewRow('admin', bare, 'data')).toContain('missing_description');
    expect((await q<{ decision: string; decided_by_name: string }>("select decision, decided_by_name from approvals where source = 'demo' and record_key = $1 order by id", [key(bare)])).map((x) => x.decision)).toEqual(['rejected', 'reset']);
    // the owner changes the time after it was approved: the approval was for 100 minutes, not for 150
    await q(`update asana_tasks set custom_fields = jsonb_set(custom_fields, '{0,text_value}', '"150 min"') where source = 'demo' and gid = $1`, [over]);
    const { reprocess } = await import('../src/asana/sync.js');
    await reprocess('demo', [over]);
    const again = await reviewRow('admin', over, 'data');
    expect(again).toContain('data-issue="over_estimate"');
    expect(again).not.toContain('data-approval="approved"');
    await q("delete from approvals where source = 'demo' and task_gid = any($1)", [[over, bare, techTask]]);
    await q("delete from time_records where source = 'demo' and task_gid = any($1)", [[over, bare, techTask]]);
    await q("delete from asana_tasks where source = 'demo' and gid = any($1)", [[over, bare, techTask]]);
    await q("update people set approves_teams = '{}'");
  });
});

describe('the team day view', () => {
  it('shows worked time against "till now" and the 8 hour target, the last work on the 12-hour clock, and no fixed break', async () => {
    const r = await req('admin', 'GET', '/team/data?date=2026-11-29');
    expect(r.text).toContain('Till now');
    expect(r.text).toContain('Of 8 h');
    expect(r.text).not.toContain('<rect class="brk"'); // no break is drawn unless one was really recorded
    expect(r.text).toContain('data-breaks="0"');
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(r.text)?.[0] ?? '';
    expect(row).toContain('data-till-now="480"'); // a past day: the whole 8 hours were expected
    expect(row).toContain('43.8%'); // 210 worked of 480
    expect(row).toContain('data-remaining="270"');
    expect(row).toMatch(/<b><bdi dir="ltr">\d{1,2}:\d{2} (AM|PM)<\/bdi><\/b>/); // last work, never 24-hour, and not reordered in Arabic
    expect(row).not.toMatch(/>\s*1[3-9]:\d{2}\s*</);
    // every span of work is its own block that names its task and opens it
    expect(row).toMatch(/<a href="\/tasks\/\d+" aria-label="[^"]+"><rect class="v[^"]*"[^>]*data-tip="[^"]*\d{1,2}:\d{2} (AM|PM)–\d{1,2}:\d{2} (AM|PM)/);
  });
  it('every day bar starts at 8:00 AM, even when one person started earlier; the early work is named under their bar', async () => {
    const z = await personId('Omar');
    expect((await req('admin', 'POST', '/api/sessions', { person_id: String(z), date: '2026-11-25', start: '07:30', end: '08:30', note: 'early' })).status).toBe(303);
    const page = (await req('admin', 'GET', '/team/data?date=2026-11-25')).text;
    const firstTicks = [...page.matchAll(/<div class="tlticks"><span>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(firstTicks.length).toBeGreaterThan(1);
    expect(new Set(firstTicks)).toEqual(new Set(['8:00 AM']));
    expect(new RegExp(`<tr data-person="${z}"[\\s\\S]*?</tr>`).exec(page)?.[0]).toContain('data-before-start="30"'); // 7:30 → 8:00
    await q("delete from work_sessions where person_id = $1 and note = 'early'", [z]);
  });
  it('a task in progress that lacks what it should have had before starting is flagged in bright orange, saying what is missing', async () => {
    const mk = async (gid: string, cf: unknown[], notes: string, projects: string[]) => q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, $2, $3, '1209100000000001', 'Raha', false, now(), $4, $5, $6)`, [gid, `Flag ${gid}`, notes, JSON.stringify(cf), JSON.stringify(projects.map((g) => ({ project: { gid: g } }))), projects]);
    const status = { gid: '1208086853596939', name: 'Status', type: 'enum', enum_value: { name: 'In Progress' }, display_value: 'In Progress' };
    const start = { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '10:15 AM' }; const est = { gid: '1208071392530748', name: 'Estimated time', type: 'text', text_value: '45 M' };
    const imp = { gid: '1204601663373271', name: 'Importance', type: 'multi_enum', display_value: 'Important' };
    const good = '1220990000000801'; const noBrand = '1220990000000802'; const bare = '1220990000000803';
    await mk(good, [status, start, est, imp], 'what to do', ['1203264719876738', '1210182543396088']); // team board + brand, everything filled
    await mk(noBrand, [status, start, est, { ...imp, display_value: null }], '', ['1203264719876738']); // on the team board only, no description, no importance
    await mk(bare, [status], 'desc', ['1203264719876738', '1210182543396088']); // no estimate, no Start: cannot even be placed on the bar
    const page = (await req('admin', 'GET', '/team/data')).text;
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(page)?.[0] ?? '';
    await q("delete from asana_tasks where source = 'demo' and gid = any($1)", [[good, noBrand, bare]]);
    if (!row.includes('<svg')) return; // not a working day today
    expect(new RegExp(`<a href="/tasks/${good}"[^>]*><rect class="p"`).test(row)).toBe(true); // plain amber
    const flagged = new RegExp(`<a href="/tasks/${noBrand}"[^>]*><rect class="pb"[^>]*data-missing="([^"]*)"`).exec(row);
    expect(flagged?.[1]).toBe('brand,description,importance');
    expect(row).toContain('Missing: the brand project');
    expect(new RegExp(`class="chip progbad" href="/tasks/${bare}" data-missing="estimate,importance,start"`).test(row)).toBe(true);
  });
  it('the team lead is listed first in their own team, on the team page and on the overview', async () => {
    const order = (html: string, scope: RegExp) => [...(scope.exec(html)?.[0] ?? '').matchAll(/class="pname"[^>]*>([^<]+)</g)].map((m) => m[1]);
    const dataTable = /<table class="grid team">[\s\S]*?<\/table>/; const dataCard = /data-team="data"[\s\S]*?<\/article>/;
    expect(order((await req('admin', 'GET', '/team/data?date=2026-11-29')).text, dataTable)[0]).toBe('Mona'); // by name: Mona, Omar, Raha
    await q("update people set approves_teams = '{data}' where display_name = 'Raha'");
    expect(order((await req('admin', 'GET', '/team/data?date=2026-11-29')).text, dataTable)).toEqual(['Raha', 'Mona', 'Omar']);
    expect(order((await req('admin', 'GET', '/overview?from=2026-11-29&to=2026-11-29')).text, dataCard)).toEqual(['Raha', 'Mona', 'Omar']);
    await q("update people set approves_teams = '{}' where display_name = 'Raha'");
  });
  it('on the overview each person has the same two places, always there: over the estimate (red) and needs fixing (amber)', async () => {
    const page = (await req('admin', 'GET', '/overview?from=2026-11-23&to=2026-11-30')).text;
    const rows = [...page.matchAll(/<tr data-person="(\d+)">[\s\S]*?<\/tr>/g)].map((m) => m[0]);
    expect(rows.length).toBeGreaterThan(3);
    for (const row of rows) {
      // one cell per person, so nothing is pushed out of the card; both places inside it, in the same order
      expect([...row.matchAll(/<td/g)].length).toBe(1);
      const slots = /<span class="pflags">([\s\S]*?)<\/span>\s*<\/div>/.exec(row)?.[1] ?? '';
      expect([...slots.matchAll(/class="chip (over|fix)( zero)?"/g)].map((m) => m[1])).toEqual(['over', 'fix']);
    }
    // a place with nothing in it is shown empty (no link); one with something links to exactly those tasks
    expect(rows.some((r) => /<span class="chip fix zero"[^>]*>0<\/span>/.test(r))).toBe(true);
    expect(rows.some((r) => /<a class="chip fix" href="\/review\?[^"]*only=fix#issues"[^>]*>[1-9]\d*<\/a>/.test(r))).toBe(true);
  });
  it('each team page opens with the same headline figures as the overview, for that team alone', async () => {
    const team = (await req('admin', 'GET', '/team/data?date=2026-11-29')).text;
    for (const id of ['hero-recorded', 'kpi-till-now', 'kpi-of-target', 'kpi-remaining', 'kpi-over', 'kpi-awaiting']) expect(team).toContain(`id="${id}"`);
    const figure = (html: string) => /id="hero-recorded">([^<]+)</.exec(html)?.[1];
    const all = (await req('admin', 'GET', '/overview?from=2026-11-29&to=2026-11-29')).text;
    const asMinutes = (v: string | undefined) => { const m = /(\d+)h (\d+)m/.exec(v ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
    const teamTotal = (await q<{ m: number }>("select coalesce(sum(r.duration_minutes), 0)::int m from time_records r join people p on p.asana_user_gid = r.person_gid where r.source = 'demo' and r.countable and p.team_slug = 'data' and p.active and r.work_date = '2026-11-29'"))[0]?.m;
    expect(asMinutes(figure(team))).toBe(teamTotal); // the team's own total, not the company's
    expect(asMinutes(figure(all))).toBeGreaterThan(asMinutes(figure(team))); // the overview adds the other teams
    expect(team).toContain('/review?from=2026-11-29&amp;to=2026-11-29&amp;team=data&only=approval');
    expect((await req('admin', 'GET', '/team/data?from=2026-11-25&to=2026-11-29')).text).toContain('id="kpi-of-target"');
  });
  it('a task left In Progress from an earlier day is not drawn on today\'s bar: it is listed under it, saying since when', async () => {
    const cf = [{ gid: '1208086853596939', name: 'Status', type: 'enum', enum_value: { name: 'In Progress' }, display_value: 'In Progress' },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '5:15 PM', display_value: '5:15 PM' }, { gid: '1208071392530748', name: 'Estimated time', type: 'text', text_value: '1 hours', display_value: '1 hours' },
      { gid: '1204601663373271', name: 'Importance', type: 'multi_enum', display_value: 'Important' }];
    const mk = (gid: string, modified: string) => q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, $2, 'desc', '1209100000000001', 'Raha', false, ${modified}, $3, $4, $5)`, [gid, `Left open ${gid}`, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }, { project: { gid: '1210182543396088', name: 'Yammak' } }]), ['1203264719876738', '1210182543396088']]);
    const untouched = '1220990000000891'; const typedEarlier = '1220990000000892'; const forLater = '1220990000000893';
    // a copy prepared for a coming day (due in two days, values carried over): it is that day's task, not today's
    await mk(forLater, 'now()'); await q("update asana_tasks set due_on = (now() + interval '2 days')::date where gid = $1", [forLater]);
    await mk(untouched, "now() - interval '2 days'"); // nobody has touched it for two days, and Asana kept no record of the Start being typed
    await mk(typedEarlier, 'now()'); // touched today, but its Start time was typed two days ago
    // the date on the task decides: due yesterday, so it is yesterday's work left open, even though it was touched today
    const overdue = '1220990000000894'; const spanning = '1220990000000895';
    await mk(overdue, 'now()'); await q("update asana_tasks set due_on = (now() - interval '1 day')::date where gid = $1", [overdue]);
    // a task that runs over several days (started yesterday, due tomorrow) is today's too
    await mk(spanning, 'now()'); await q("update asana_tasks set start_on = (now() - interval '1 day')::date, due_on = (now() + interval '1 day')::date where gid = $1", [spanning]);
    await q(`insert into field_stories (source, gid, task_gid, field_gid, created_by_gid, created_by_name, created_at, new_value) values ('demo', 'fs-left-1', $1, '1209261269888418', '1209100000000001', 'Raha', now() - interval '2 days', '5:15 PM')`, [typedEarlier]);
    const today = (await req('admin', 'GET', '/team/data')).text;
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(today)?.[0] ?? '';
    await q("delete from field_stories where gid = 'fs-left-1'"); await q("delete from asana_tasks where source = 'demo' and gid = any($1)", [[untouched, typedEarlier, forLater, overdue, spanning]]);
    if (!row.includes('<svg')) return; // not a working day today
    expect(row).not.toContain(`/tasks/${forLater}`); // neither a block nor a line under the bar
    expect(new RegExp(`<a href="/tasks/${spanning}"[^>]*><rect`).test(row)).toBe(true);
    for (const gid of [untouched, typedEarlier, overdue]) {
      expect(new RegExp(`<a href="/tasks/${gid}"[^>]*><rect`).test(row)).toBe(false); // no block on today's bar
      const chip = new RegExp(`<a class="chip prog[^"]*" href="/tasks/${gid}"[^>]*data-tip="([^"]*)"`).exec(row)?.[1] ?? '';
      expect(chip).toContain('In progress since'); // and the day it was started
    }
  });
  it('a task in progress today is drawn in amber for its estimated time from its Start', async () => {
    const gid = '1220990000000888';
    const cf = [{ gid: '1208086853596939', name: 'Status', type: 'enum', enum_value: { name: 'In Progress' }, display_value: 'In Progress' },
      { gid: '1209261269888418', name: 'Start Time', type: 'text', text_value: '10:15 AM', display_value: '10:15 AM' }, { gid: '1208071392530748', name: 'Estimated time', type: 'text', text_value: '45 M', display_value: '45 M' },
      { gid: '1204601663373271', name: 'Importance', type: 'multi_enum', display_value: 'Important' }];
    // everything it needs: on the team board and on a brand, description, importance, estimate and Start
    await q(`insert into asana_tasks (source, gid, name, notes, assignee_gid, assignee_name, completed, modified_at, custom_fields, memberships, effective_projects)
      values ('demo', $1, 'Report in progress', 'desc', '1209100000000001', 'Raha', false, now(), $2, $3, $4)`, [gid, JSON.stringify(cf), JSON.stringify([{ project: { gid: '1203264719876738', name: 'Data Tasks' } }, { project: { gid: '1210182543396088', name: 'Yammak' } }]), ['1203264719876738', '1210182543396088']]);
    const today = (await req('admin', 'GET', '/team/data')).text;
    const row = /data-person="\d+">\s*<td data-label="Person"><a[^>]*>Raha<\/a>[\s\S]*?<\/tr>/.exec(today)?.[0] ?? '';
    await q("delete from asana_tasks where source = 'demo' and gid = $1", [gid]);
    if (/class="notice"/.test(today) && !row.includes('<svg')) return; // not a working day today: no timeline to draw on
    expect(row).toContain(`<a href="/tasks/${gid}"`);
    expect(row).toMatch(/<rect class="p"[^>]*data-tip="In progress: Report in progress\nestimated 0h 45m · 10:15 AM–11:00 AM"/);
  });
});

describe('settings validation', () => {
  it('rejects an invalid shift and accepts a valid one', async () => {
    expect((await req('admin', 'POST', '/settings/schedule', { timezone: 'Asia/Riyadh', wd0: '1', shiftStart: '18:00', shiftEnd: '09:00', breakStart: '13:00', breakMinutes: '60' })).status).toBe(400);
    expect((await req('admin', 'POST', '/settings/schedule', { timezone: 'Mars/Base', wd0: '1', shiftStart: '09:00', shiftEnd: '18:00', breakStart: '13:00', breakMinutes: '60' })).status).toBe(400);
    expect((await req('admin', 'POST', '/settings/schedule', { timezone: 'Asia/Riyadh', wd0: '1', wd1: '1', wd2: '1', wd3: '1', wd4: '1', shiftStart: '09:00', shiftEnd: '18:00', breakStart: '13:00', breakMinutes: '60', warn: '15' })).status).toBe(303);
  });
});
