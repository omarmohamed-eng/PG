import { html, safeUrl } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, layout, mins, pctText, selectOpts, TEAMS, coverageBanner, dt } from './layout.js';
import { commentsList, loadComments, dateParam, pencil, recordsTable, todayLocal } from './pages-team.js';
import { canApproveTeam, canEditTeam, canReadTask, readableProjects, seesDecisions } from '../services/auth.js';
import { asLogged } from '../services/approvals.js';
import { reviewData } from '../services/review.js';
import { listPeople, asanaUserNames, type RecordRow } from '../services/team.js';
import { weeklySummary } from '../services/weekly.js';
import { generateWeekDrafts, weekDrafts } from '../services/journeys.js';
import { loadProjectConfigs } from '../asana/sync.js';
import { FIELD_KEYS, type FieldKey, type ProjectConfig } from '../asana/normalize.js';
import { addDays, weekStart, daysBetween } from '../lib/time.js';
import { q, q1, notifyChange } from '../db.js';

const principal = (ctx: Ctx) => ctx.principal as NonNullable<Ctx['principal']>;

/** The fields the owner wants to see on a task, in this order. Others on the Asana task are not shown. */
const SHOWN_FIELDS: FieldKey[] = ['importance', 'estimated_time', 'status', 'start_time', 'end_time', 'total_time'];
type RawField = { gid: string; name?: string; type?: string; text_value?: string | null; display_value?: string | null; enum_value?: { name?: string } | null };
const rawOf = (f: RawField | undefined) => (f ? f.text_value ?? f.enum_value?.name ?? f.display_value ?? null : null);
/** A task's shown fields, matched by the GID its projects map (a task in two projects can carry two Total time fields). */
function shownFields(cf: RawField[], effective: string[], projects: Map<string, ProjectConfig>): { key: FieldKey; field: RawField | undefined; gid: string }[] {
  const mapped = effective.map((g) => projects.get(g)).filter((x): x is ProjectConfig => !!x && x.enabled).sort((a, b) => a.priority - b.priority);
  return SHOWN_FIELDS.flatMap((key) => [...new Set(mapped.map((x) => x.fieldMap[key]).filter((g): g is string => !!g))].map((gid) => ({ key, gid, field: cf.find((f) => f.gid === gid) })));
}
/** One value per column for lists: the first mapped field that is filled. */
const fieldCell = (list: ReturnType<typeof shownFields>, key: FieldKey) => list.filter((x) => x.key === key).map((x) => rawOf(x.field)).find((v) => v !== null && String(v).trim() !== '') ?? null;

export async function reviewPage(ctx: Ctx): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const today = todayLocal(ctx);
  let from = dateParam(ctx, 'from', today);
  let to = dateParam(ctx, 'to', from);
  if (to < from) [from, to] = [to, from];
  if (daysBetween(from, to).length > 62) to = addDays(from, 61);
  const teams = TEAMS.filter((x) => ctx.visibleTeams.includes(x));
  const teamQ = ctx.query.get('team');
  const team = teamQ && teams.includes(teamQ as (typeof TEAMS)[number]) ? teamQ : null;
  if (!team && !p.is_admin && teams.length === 0 && (p.projectAccess?.size ?? 0) === 0) throw new HttpError(403, 'forbidden');
  const personId = Number(ctx.query.get('person') ?? '') || null;
  const allPeople = (await listPeople(team ?? undefined)).filter((x) => p.is_admin || (x.team_slug !== null && ctx.visibleTeams.includes(x.team_slug)));
  const r = await reviewData(ctx.source, p, ctx.settings.schedule, { from, to, team, personId, nowMs: ctx.nowMs, warnMinutes: ctx.settings.discrepancyWarnMinutes });
  const summary = r.summary.filter((s) => p.is_admin || (s.person.team_slug !== null && ctx.visibleTeams.includes(s.person.team_slug)));
  const coverage = r.coverage.filter((c) => p.is_admin || (c.person.team_slug !== null && ctx.visibleTeams.includes(c.person.team_slug)));
  const sev = (s: string) => (s === 'error' ? 'bad' : s === 'approval' ? 'over' : s === 'warning' ? 'warnc' : 'info');
  // "?only=fix" (the red count on the overview links here): just the tasks that need fixing, the person's own first
  const onlyFix = ctx.query.get('only') === 'fix';
  const onlyApproval = ctx.query.get('only') === 'approval';
  const onlyPending = ctx.query.get('only') === 'pending';
  const onlyNotCounted = ctx.query.get('only') === 'notcounted';
  const teamOf = new Map((await listPeople(undefined, true)).filter((x) => x.asana_user_gid).map((x) => [x.asana_user_gid as string, x.team_slug]));
  const mayDecide = (x: { ownerGid: string | null; teamSlug: string | null }) => canApproveTeam(p, (x.ownerGid ? teamOf.get(x.ownerGid) : null) ?? x.teamSlug);
  const back = ctx.url.pathname + ctx.url.search;
  const decideForm = (x: { recordKey?: string | null }, decision: string, label: string, cls: string, withNote = false) => html`<form method="post" action="/api/approvals" class="inline decide">${csrfField(ctx)}
    <input type="hidden" name="record_key" value="${x.recordKey ?? ''}"><input type="hidden" name="back" value="${back}"><input type="hidden" name="decision" value="${decision}">
    ${withNote ? html`<input name="note" placeholder="${t('decisionNote')}" maxlength="200">` : ''}<button class="btn small ${cls}">${label}</button></form>`;
  // "count this much instead": the time is typed the way it is typed in Asana (1h 30m, 90, 1:30); Asana is not touched
  const adjustForm = (x: { recordKey?: string | null }) => html`<form method="post" action="/api/approvals" class="inline decide adjust">${csrfField(ctx)}
    <input type="hidden" name="record_key" value="${x.recordKey ?? ''}"><input type="hidden" name="back" value="${back}"><input type="hidden" name="decision" value="adjusted">
    <input name="minutes" required maxlength="20" placeholder="${t('adjustPlaceholder')}" aria-label="${t('adjust')}"><input name="note" placeholder="${t('decisionNote')}" maxlength="200"><button class="btn small ghost">✎ ${t('adjust')}</button></form>`;
  const ownerGid = personId ? allPeople.find((x) => x.id === personId)?.asana_user_gid ?? null : null;
  const shown = onlyFix ? r.tasks.filter((x) => x.issues.some((i) => i.severity === 'error') && (!ownerGid || x.ownerGid === ownerGid))
    : onlyApproval ? r.tasks.filter((x) => x.issues.some((i) => i.severity === 'approval') && (!ownerGid || x.ownerGid === ownerGid))
      : onlyPending ? r.tasks.filter((x) => x.awaiting && (!ownerGid || x.ownerGid === ownerGid))
        : onlyNotCounted ? r.tasks.filter((x) => x.notCounted && (!ownerGid || x.ownerGid === ownerGid)) : r.tasks;
  const body = html`<h1>${t('review')}</h1>
  <form class="filters" method="get">
    <label>${t('from')} <input type="date" name="from" value="${from}"></label><label>${t('to')} <input type="date" name="to" value="${to}"></label>
    <label>${t('team')} <select name="team"><option value="">${t('all')}</option>${selectOpts(teams.map((x) => [x, t(x)]), team)}</select></label>
    <label>${t('person')} <select name="person"><option value="">${t('all')}</option>${selectOpts(allPeople.map((x) => [String(x.id), x.display_name]), personId ? String(personId) : '')}</select></label>
    <button>${t('apply')}</button></form>
  ${coverageBanner(ctx)}
  <section id="review" data-live-region>
  <h2>${t('person')}</h2>
  <table class="grid"><thead><tr><th>${t('person')}</th><th>${t('tasks')}</th><th>${t('complete')}</th><th>${t('needsFix')}</th><th>${t('overEstimate')}</th><th>${t('awaitingDecision')}</th><th>${t('uncovered')}</th></tr></thead><tbody>
  ${summary.map((s) => html`<tr class="${s.needsFix || s.uncoveredMinutes ? 'warnrow' : 'okrow'}"><td data-label="${t('person')}">${s.person.display_name}</td><td data-label="${t('tasks')}">${s.tasks}</td>
    <td data-label="${t('complete')}">${s.complete}</td><td data-label="${t('needsFix')}" class="${s.needsFix ? 'bad' : 'ok'}">${s.needsFix}</td><td data-label="${t('overEstimate')}" class="${s.needsApproval ? 'bad' : 'ok'}">${s.needsApproval}</td><td data-label="${t('awaitingDecision')}">${s.awaiting ? html`<a href="/review?from=${from}&to=${to}&team=${s.person.team_slug ?? ''}&person=${s.person.id}&only=pending#issues">${s.awaiting}</a> <small>(${mins(ctx, s.awaitingMinutes)})</small>` : html`<span class="ok">✓</span>`}</td><td data-label="${t('uncovered')}">${mins(ctx, s.uncoveredMinutes)} <small>(${s.gapDays}d)</small></td></tr>`)}
  </tbody></table>
  <h2 id="issues">${t('issues')}</h2>
  ${onlyNotCounted ? html`<p class="notice">${t('onlyNotCounted')} · <a href="/review?from=${from}&to=${to}${team ? `&team=${team}` : ''}${personId ? `&person=${personId}` : ''}">${t('showAll')}</a></p>` : ''}
  ${onlyPending ? html`<p class="notice">${t('onlyPending')} · <a href="/review?from=${from}&to=${to}${team ? `&team=${team}` : ''}${personId ? `&person=${personId}` : ''}">${t('showAll')}</a></p>` : ''}
  ${onlyApproval ? html`<p class="notice">${t('onlyApproval', { pct: String(ctx.settings.schedule.estimateTolerancePct ?? 25) })} · <a href="/review?from=${from}&to=${to}${team ? `&team=${team}` : ''}${personId ? `&person=${personId}` : ''}">${t('showAll')}</a></p>` : ''}
  ${onlyFix && shown.some((x) => x.skippable && mayDecide(x)) ? html`<form method="post" action="/api/approvals/bulk" class="row" id="skip-all">${csrfField(ctx)}<input type="hidden" name="decision" value="skipped"><input type="hidden" name="back" value="${back}">
    <input type="hidden" name="record_keys" value="${shown.filter((x) => x.skippable && mayDecide(x) && x.recordKey).map((x) => x.recordKey as string).join(',')}"><input name="note" placeholder="${t('decisionNote')}" maxlength="200">
    <button class="btn small ghost">${t('skipAll', { n: String(shown.filter((x) => x.skippable && mayDecide(x) && x.recordKey).length) })}</button></form>` : ''}
  ${onlyFix ? html`<p class="notice">${t('onlyFix')} · <a href="/review?from=${from}&to=${to}${team ? `&team=${team}` : ''}${personId ? `&person=${personId}` : ''}">${t('showAll')}</a></p>` : ''}
  ${shown.length === 0 ? html`<p>${t('noData')}</p>` : html`<table class="grid review"><thead><tr><th>${t('task')}</th><th>${t('owner')}</th><th>${t('enteredBy')}</th><th>${t('rawTotal')}</th><th>${t('parsed')}</th><th>${t('f_estimated_time')}</th><th>${t('rawStart')}/${t('rawEnd')}</th><th>${t('issues')}</th></tr></thead><tbody>
  ${shown.map((x) => { const url = safeUrl(x.url); return html`<tr data-task="${x.gid}" class="${x.issues.some((i) => i.severity === 'error') ? 'warnrow' : 'okrow'}${x.issues.some((i) => i.severity === 'approval') ? ' overrow' : ''}">
    <td data-label="${t('task')}" data-counted="${x.countable && (x.minutes ?? 0) > 0 ? '1' : '0'}">${x.parentName ? html`<small>${x.parentName} ›</small> ` : ''}<a href="/tasks/${x.gid}">${x.name}</a>${x.completed ? ' ✓' : ''} ${url ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">↗</a>` : ''}<br><small>${x.projectName ?? ''}</small></td>
    <td data-label="${t('owner')}">${x.ownerName ?? '—'}</td>
    <td data-label="${t('enteredBy')}">${x.workerName ?? (x.pending ? html`<span class="muted">…</span>` : html`<span class="bad">?</span>`)}</td>
    <td data-label="${t('rawTotal')}">${x.pending ? html`<small class="warnc">${t('pendingShort')}</small>` : html`<code>${x.rawTotal === null ? '∅' : JSON.stringify(x.rawTotal)}</code>`}</td>
    <td data-label="${t('parsed')}">${x.minutes === null ? '—' : x.originalMinutes ? html`<s class="muted">${mins(ctx, x.originalMinutes)}</s><br><b>${mins(ctx, x.minutes)}</b>` : mins(ctx, x.minutes)}</td>
    <td data-label="${t('f_estimated_time')}" data-estimate-minutes="${x.estimateMinutes ?? ''}" data-over-minutes="${x.overMinutes ?? ''}">${x.estimateMinutes === null || x.estimateMinutes === undefined ? html`<code>${x.estimateRaw ?? '∅'}</code>` : html`<b>${mins(ctx, x.estimateMinutes)}</b>`}${x.overMinutes
      ? html`<br><small class="${x.issues.some((i) => i.code === 'over_estimate') ? 'bad' : 'muted'}">${t('overBy')} <b>+${mins(ctx, x.overMinutes)}</b>${x.overPct ? ` (+${x.overPct}%)` : ''}</small>` : ''}</td>
    <td data-label="${t('rawStart')}"><code>${x.rawStart ?? '∅'}</code> → <code>${x.rawEnd ?? '∅'}</code></td>
    <td data-label="${t('issues')}">${x.issues.length === 0 ? html`<span class="ok">✓ ${t('complete')}</span>` : x.issues.map((i) => html`<span class="chip ${sev(i.severity)}" data-issue="${i.code}">${i.code === 'not_processed' ? t('notProcessed') : ctx.lang === 'ar' && i.detailAr ? i.detailAr : i.detail}</span>`)}
      ${x.approval ? html`<div class="decision" data-approval="${x.approval.decision}"${x.originalMinutes ? html` data-original-minutes="${x.originalMinutes}"` : ''}><span class="chip ${x.approval.decision === 'rejected' ? 'bad' : 'okchip'}">${x.approval.decision === 'approved' ? t('approvedBy') : x.approval.decision === 'skipped' ? t('skippedBy') : x.approval.decision === 'adjusted' ? t('adjustedBy') : t('rejectedBy')} ${x.approval.by} · ${dt(ctx, Date.parse(x.approval.at))}</span>${mayDecide(x) ? decideForm(x, 'reset', t('undoDecision'), 'ghost') : ''}
        ${mayDecide(x) && x.adjustable && x.recordKey ? pencil(ctx, x.recordKey, { reject: x.approval.decision !== 'rejected' }) : ''}</div>`
    : x.awaiting ? html`<div class="decision" data-approval="pending"><span class="chip warnc">${t('awaitingDecision')}</span>${mayDecide(x) ? html`${decideForm(x, 'approved', `✓ ${t('approve')}`, 'good')}${adjustForm(x)}${decideForm(x, 'rejected', `✕ ${t('reject')}`, 'danger', true)}` : ''}</div>`
    : x.skippable && mayDecide(x) ? html`<div class="decision" data-approval="none">${decideForm(x, 'skipped', t('skip'), 'ghost', true)}</div>`
    // counted and not flagged: it simply counts; a lead may still count another time for it, or take it out
    : mayDecide(x) && x.adjustable && x.recordKey ? html`<div data-approval="counted">${pencil(ctx, x.recordKey)}</div>` : ''}</td></tr>`; })}
  </tbody></table>`}
  <h2>${t('coverageGaps')}</h2>
  ${coverage.filter((c) => c.uncovered > 0).length === 0 ? html`<p class="ok">✓</p>` : html`<table class="grid"><thead><tr><th>${t('person')}</th><th>${t('date')}</th><th>${t('tillNow')}</th><th>${t('workedTime')}</th><th>${t('idle')}</th><th>${t('uncovered')}</th></tr></thead><tbody>
    ${coverage.filter((c) => c.uncovered > 0).map((c) => html`<tr><td data-label="${t('person')}"><a href="/team/${c.person.team_slug}/person/${c.person.id}?from=${c.date}&to=${c.date}">${c.person.display_name}</a></td><td data-label="${t('date')}">${c.date}</td>
      <td data-label="${t('tillNow')}">${mins(ctx, c.scheduled)}</td><td data-label="${t('workedTime')}">${mins(ctx, c.verified)}</td><td data-label="${t('idle')}">${mins(ctx, c.idle)}</td><td data-label="${t('uncovered')}" class="warn">${mins(ctx, c.uncovered)}</td></tr>`)}
  </tbody></table>`}
  </section>`;
  return { body: layout(ctx, t('review'), body) };
}

export async function tasksPage(ctx: Ctx): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const search = (ctx.query.get('q') ?? '').trim().slice(0, 100);
  const projects = await loadProjectConfigs();
  const rows = await q<{ gid: string; name: string; assignee_name: string | null; completed: boolean; raw_total: string | null; duration_minutes: number | null; countable: boolean | null; reason_code: string | null; work_date: string | null; custom_fields: RawField[]; effective_projects: string[] }>(
    `select t.gid, t.name, t.assignee_name, t.completed, r.raw_total, r.duration_minutes, r.countable, r.reason_code, r.work_date, t.custom_fields, t.effective_projects from asana_tasks t
     left join time_records r on r.source = t.source and r.task_gid = t.gid and r.kind = 'asana_custom' and r.is_current
     where t.source = $1 and not t.deleted and ($2::text[] is null or t.effective_projects && $2) and ($3 = '' or t.name ilike '%' || $3 || '%' or t.gid = $3)
     order by t.modified_at desc nulls last limit 200`, [ctx.source, readableProjects(p), search]);
  const body = html`<h1>${t('tasks')}</h1>
  <form class="filters" method="get"><input name="q" value="${search}" placeholder="${t('task')} / GID"><button>${t('apply')}</button></form>
  <section id="tasks" data-live-region><table class="grid"><thead><tr><th>${t('task')}</th><th>${t('owner')}</th>${SHOWN_FIELDS.map((k) => html`<th>${t(`f_${k}`)}</th>`)}<th>${t('parsed')}</th><th>${t('date')}</th><th>${t('counted')}</th></tr></thead><tbody>
  ${rows.map((r) => { const f = shownFields(r.custom_fields ?? [], r.effective_projects, projects); return html`<tr><td data-label="${t('task')}"><a href="/tasks/${r.gid}">${r.name}</a>${r.completed ? ' ✓' : ''}</td><td data-label="${t('owner')}">${r.assignee_name ?? '—'}</td>
    ${SHOWN_FIELDS.map((k) => { const v = k === 'total_time' ? r.raw_total ?? fieldCell(f, k) : fieldCell(f, k); return html`<td data-label="${t(`f_${k}`)}" data-field="${k}">${v === null || String(v).trim() === '' ? html`<span class="muted">—</span>` : html`<bdi>${v}</bdi>`}</td>`; })}
    <td data-label="${t('parsed')}">${mins(ctx, r.duration_minutes)}</td><td data-label="${t('date')}">${r.work_date ?? '—'}</td>
    <td data-label="${t('counted')}">${r.countable ? '✓' : r.reason_code ?? '—'}</td></tr>`; })}</tbody></table></section>`;
  return { body: layout(ctx, t('tasks'), body) };
}

export async function taskDetailPage(ctx: Ctx, gid: string): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const task = await q1<{ gid: string; name: string; notes: string | null; permalink_url: string | null; completed: boolean; completed_at: Date | null; assignee_gid: string | null; assignee_name: string | null; parent_gid: string | null; parent_name: string | null; custom_fields: { gid: string; name?: string; type?: string; text_value?: string | null; display_value?: string | null; enum_value?: { name?: string } | null }[]; effective_projects: string[]; memberships: { project?: { gid: string; name?: string } }[] }>(
    `select t.gid, t.name, t.notes, t.permalink_url, t.completed, t.completed_at, t.assignee_gid, t.assignee_name, t.parent_gid, pt.name as parent_name, t.custom_fields, t.effective_projects, t.memberships
     from asana_tasks t left join asana_tasks pt on pt.source = t.source and pt.gid = t.parent_gid where t.source = $1 and t.gid = $2`, [ctx.source, gid]);
  if (!task) throw new HttpError(404, 'not found');
  // readable through the project, or because it is the viewer's own task
  const own = !!p.person_id && !!task.assignee_gid && (await q1<{ ok: boolean }>('select true as ok from people where id = $1 and asana_user_gid = $2', [p.person_id, task.assignee_gid]))?.ok === true;
  if (!own && !canReadTask(p, task.effective_projects)) throw new HttpError(403, 'forbidden');
  const records = await q<RecordRow>(`select r.*, t.name as task_name, t.parent_gid, t.effective_projects from time_records r join asana_tasks t on t.source = r.source and t.gid = r.task_gid where r.source = $1 and r.task_gid = $2 order by r.kind, r.id`, [ctx.source, gid]);
  const names = await asanaUserNames(ctx.source);
  // whoever decides for the owner's team may adjust the time from here too
  const taskTeam = task.assignee_gid ? (await q1<{ team_slug: string | null }>('select team_slug from people where asana_user_gid = $1 and active', [task.assignee_gid]))?.team_slug ?? null : null;
  // their own task, seen from their own account: the time as they logged it (a lead's adjustment is for those who see the team)
  const ownTeam = own ? (await q1<{ team_slug: string | null }>('select team_slug from people where id = $1', [p.person_id]))?.team_slug ?? null : null;
  if (own && !seesDecisions(p, ownTeam)) records.splice(0, records.length, ...records.map(asLogged));
  const subs = await q<{ gid: string; name: string }>('select gid, name from asana_tasks where source = $1 and parent_gid = $2 and not deleted order by name', [ctx.source, gid]);
  const comments = await loadComments(ctx.source, [gid]);
  const url = safeUrl(task.permalink_url);
  const body = html`<h1 id="task-title">${task.name}</h1>
  <p class="meta">${task.parent_gid ? html`<span class="pill">${t('subtaskOf')} <a href="/tasks/${task.parent_gid}">${task.parent_name ?? task.parent_gid}</a></span>` : ''}
    <span class="pill">GID <code>${task.gid}</code></span><span class="pill">${t('owner')}: ${task.assignee_name ?? '—'}</span><span class="pill">${task.completed ? `✓ ${ctx.t('complete')}` : 'Open'}</span>
    <span class="pill">${t('projects')}: ${task.memberships.map((m) => m.project?.name ?? m.project?.gid).join(', ') || `(inherited: ${task.effective_projects.join(', ')})`}</span>
    ${url ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">${t('openAsana')} ↗</a>` : ''}</p>
  <section id="task-records" data-live-region>
  <h2>${t('recorded')}</h2>${records.length ? recordsTable(ctx, records, names, canApproveTeam(p, taskTeam)) : html`<p class="notice" id="pending-note">${t('notProcessed')}</p>`}
  ${records.filter((r) => r.kind === 'asana_custom').map((r) => html`<details><summary>Field resolution</summary><pre class="json">${JSON.stringify(r.details, null, 2)}</pre></details>`)}
  <h2>${t('taskFields')}</h2>
  <table class="grid" id="task-fields"><thead><tr><th>${t('name')}</th><th>${t('valueAsTyped')}</th><th>GID</th></tr></thead><tbody>
  ${shownFields(task.custom_fields, task.effective_projects, await loadProjectConfigs()).map((x) => html`<tr data-field="${x.key}"><td>${x.field?.name ?? t(`f_${x.key}`)}</td><td><code>${JSON.stringify(rawOf(x.field))}</code></td><td><code>${x.gid}</code></td></tr>`)}</tbody></table>
  </section>
  <h2>${t('description')}</h2><div class="notes card" dir="auto">${task.notes?.trim() ? task.notes : '∅'}</div>
  ${comments.length ? html`<h2>${t('comments')}</h2>${commentsList(ctx, comments, names, 'task-comments')}` : ''}
  ${subs.length ? html`<h2>Subtasks</h2><ul>${subs.map((s) => html`<li><a href="/tasks/${s.gid}">${s.name}</a></li>`)}</ul>` : ''}`;
  return { body: layout(ctx, task.name, body) };
}

export async function projectsPage(ctx: Ctx): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const projects = [...(await loadProjectConfigs()).values()].sort((a, b) => a.priority - b.priority)
    .filter((x) => p.is_admin || p.projectAccess?.has(x.gid));
  const verif = new Map((await q<{ gid: string; verification: unknown; verified_at: Date | null }>('select gid, verification, verified_at from projects')).map((r) => [r.gid, r]));
  const body = html`<h1>${t('projects')}</h1>
  <p class="muted">Field GIDs are matched by GID per project membership — never by field name. Changing a mapping reprocesses stored records (idempotent, no double counting).</p>
  ${projects.map((pr) => { const v = verif.get(pr.gid); return html`<article class="card" id="project-${pr.gid}">
    <h2>${pr.name} <small><code>${pr.gid}</code></small> ${pr.enabled ? html`<span class="ok">● ${t('enabled')}</span>` : html`<span class="muted">○</span>`}</h2>
    ${p.is_admin ? html`<form method="post" action="/projects/${pr.gid}" class="grid-form">${csrfField(ctx)}
      <label><input type="checkbox" name="enabled" value="1" ${pr.enabled ? 'checked' : ''}> ${t('enabled')}</label>
      <label>${t('name')} <input name="name" value="${pr.name}"></label>
      <label>${t('team')} <select name="team_slug"><option value="">—</option>${selectOpts(TEAMS.map((x) => [x, t(x)]), pr.teamSlug)}</select></label>
      <label>Priority <input type="number" name="priority" value="${pr.priority}"></label>
      ${FIELD_KEYS.map((k) => html`<label>${k} GID <input name="field_${k}" value="${pr.fieldMap[k] ?? ''}" pattern="\\d*" inputmode="numeric"></label>`)}
      <fieldset><legend>Required in Data Review</legend>
        ${(['total_time', 'description', 'start_end', 'date', 'estimate'] as const).map((k) => html`<label><input type="checkbox" name="req_${k}" value="1" ${pr.requirements[k] ? 'checked' : ''}> ${k}</label>`)}</fieldset>
      <label>Attribution fallback <select name="attributionFallback">${selectOpts([['none', 'none (verified only)'], ['assignee', 'assignee (labelled)']], pr.options.attributionFallback)}</select></label>
      <label>Date fallback <select name="dateFallback">${selectOpts([['none', 'none (verified only)'], ['completed_at', 'completed date (labelled)'], ['due_on', 'due date (labelled)']], pr.options.dateFallback)}</select></label>
      <button>${t('save')}</button></form>` : html`<p>${FIELD_KEYS.map((k) => html`<span class="pill">${k}: <code>${pr.fieldMap[k] ?? '—'}</code></span> `)}</p>`}
    <details><summary>Verification ${v?.verified_at ? `(${v.verified_at.toISOString()})` : '(not verified yet)'}</summary><pre class="json">${JSON.stringify(v?.verification ?? null, null, 2)}</pre></details>
  </article>`; })}
  ${p.is_admin ? html`<form method="post" action="/projects/add" class="card row">${csrfField(ctx)}<h2>+ ${t('projects')}</h2><input name="gid" placeholder="Project GID" pattern="\\d+" required><input name="name" placeholder="${t('name')}" required><button>${t('save')}</button></form>` : ''}`;
  return { body: layout(ctx, t('projects'), body) };
}

export async function weeklyPage(ctx: Ctx): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const teams = TEAMS.filter((x) => ctx.visibleTeams.includes(x));
  if (teams.length === 0) throw new HttpError(403, 'forbidden');
  const teamQ = ctx.query.get('team');
  const team = teamQ && teams.includes(teamQ as (typeof TEAMS)[number]) ? teamQ : (teams[0] as string);
  const week = weekStart(dateParam(ctx, 'week', todayLocal(ctx)));
  const w = await weeklySummary(ctx.source, team, week, p, ctx.settings.schedule, ctx.nowMs);
  const delta = (a: number, b: number) => { const d = a - b; return d === 0 ? '±0' : `${d > 0 ? '+' : ''}${mins(ctx, d)}`; };
  const body = html`<h1>${t('weekly')}</h1>
  <form class="filters" method="get"><label>${t('team')} <select name="team">${selectOpts(teams.map((x) => [x, t(x)]), team)}</select></label>
    <label>${t('week')} <input type="date" name="week" value="${week}"></label><button>${t('apply')}</button>
    <a class="btn small" href="?team=${team}&week=${addDays(week, -7)}">← ${t('previousWeek')}</a></form>
  <section id="weekly" data-live-region>
  <p>${w.start} → ${w.end} · ${t('scheduled')}: <b>${mins(ctx, w.team.scheduled)}</b> · ${t('recorded')}: <b>${mins(ctx, w.team.recorded)}</b> · ${t('occupancy')}: <b>${pctText(w.team.occupancyPct)}</b></p>
  <table class="grid"><thead><tr><th>${t('person')}</th><th>${t('scheduled')}</th><th>${t('recorded')}</th><th>Δ</th><th>${t('occupancy')}</th><th>${t('loggedRatio')}</th><th>${t('completed')}</th><th>${t('idle')}</th><th>${t('uncovered')}</th></tr></thead><tbody>
  ${w.rows.map((r) => html`<tr><td data-label="${t('person')}">${r.person.display_name}</td><td data-label="${t('scheduled')}">${mins(ctx, r.total.scheduled)}</td><td data-label="${t('recorded')}">${mins(ctx, r.total.recorded)}</td>
    <td data-label="Δ">${delta(r.total.recorded, r.prev.recorded)}</td><td data-label="${t('occupancy')}">${pctText(r.total.occupancyPct)}</td><td data-label="${t('loggedRatio')}">${r.total.loggedRatioPct === null ? t('notApplicable') : pctText(r.total.loggedRatioPct)}</td>
    <td data-label="${t('completed')}">${r.total.completed}</td><td data-label="${t('idle')}">${mins(ctx, r.total.idle)}</td><td data-label="${t('uncovered')}">${mins(ctx, r.total.uncovered)}</td></tr>`)}</tbody></table>
  <h2>${t('highlights')}</h2><ul>${w.highlights.length ? w.highlights.map((h) => html`<li>${h}</li>`) : html`<li>✓</li>`}</ul>
  </section>`;
  return { body: layout(ctx, t('weekly'), body) };
}

export async function journeysPage(ctx: Ctx): Promise<Reply> {
  const p = principal(ctx);
  const { t } = ctx;
  const canEdit = p.is_admin || canEditTeam(p, 'marketing');
  const week = weekStart(dateParam(ctx, 'week', todayLocal(ctx)));
  const drafts = await weekDrafts(week);
  const journeys = await q<{ id: number; name: string; language: string; priority: number; completed: boolean; drafted: boolean }>(
    'select j.*, exists (select 1 from journey_drafts d where d.journey_id = j.id) as drafted from journeys j order by j.completed, (j.language = \'en\') desc, j.priority, j.id');
  const body = html`<h1>${t('journeys')} — Yammak</h1>
  <p class="muted">Local drafts only. ${t('readOnlyAsana')}</p>
  <form class="filters" method="get"><label>${t('week')} <input type="date" name="week" value="${week}"></label><button>${t('apply')}</button></form>
  ${canEdit ? html`<form method="post" action="/journeys/generate" class="inline">${csrfField(ctx)}<input type="hidden" name="week" value="${week}"><button>${t('generateDrafts')}</button></form>` : ''}
  <section id="journey-drafts" data-live-region>
  <table class="grid"><thead><tr><th>${t('date')}</th><th>${t('task')}</th><th>${t('owner')}</th><th>${t('minutes')}</th></tr></thead><tbody>
  ${drafts.map((d) => html`<tr><td data-label="${t('date')}">${d.work_date}</td><td data-label="${t('task')}">${d.title}</td><td data-label="${t('owner')}">${d.owner_label ?? '—'}</td><td data-label="${t('minutes')}">${d.minutes}</td></tr>`)}
  </tbody></table>
  <h2>Journeys</h2><table class="grid"><thead><tr><th>${t('name')}</th><th>${t('language')}</th><th>Priority</th><th>${t('status')}</th></tr></thead><tbody>
  ${journeys.map((j) => html`<tr><td>${j.name}</td><td>${j.language}</td><td>${j.priority}</td><td>${j.completed ? `✓ ${t('complete')}` : j.drafted ? 'drafted' : 'queued'}
    ${canEdit && !j.completed ? html`<form method="post" action="/journeys/${j.id}/complete" class="inline">${csrfField(ctx)}<button class="link">✓</button></form>` : ''}</td></tr>`)}
  </tbody></table></section>
  ${canEdit ? html`<form method="post" action="/journeys" class="card row">${csrfField(ctx)}<input name="name" placeholder="${t('name')}" required>
    <select name="language"><option value="en">English</option><option value="ar">عربي</option></select><input type="number" name="priority" value="100"><button>${t('save')}</button></form>` : ''}`;
  return { body: layout(ctx, t('journeys'), body) };
}

export async function journeysAction(ctx: Ctx, action: 'generate' | 'add' | 'complete', id?: number): Promise<Reply> {
  const p = principal(ctx);
  if (!(p.is_admin || canEditTeam(p, 'marketing'))) throw new HttpError(403, 'forbidden');
  if (action === 'generate') await generateWeekDrafts(dateParam({ ...ctx, query: new URLSearchParams({ week: ctx.body.week ?? '' }) }, 'week', todayLocal(ctx)), ctx.settings.schedule, ctx.settings.journeyOwners);
  if (action === 'add') {
    const name = (ctx.body.name ?? '').trim().slice(0, 200);
    if (!name) throw new HttpError(400, 'name required');
    await q('insert into journeys (name, language, priority) values ($1, $2, $3) on conflict (name) do nothing', [name, ctx.body.language === 'ar' ? 'ar' : 'en', Number(ctx.body.priority) || 100]);
  }
  if (action === 'complete' && id) await q('update journeys set completed = true where id = $1', [id]);
  await notifyChange('journeys');
  return { status: 303, headers: { Location: `/journeys${ctx.body.week ? `?week=${encodeURIComponent(ctx.body.week)}` : ''}` } };
}
