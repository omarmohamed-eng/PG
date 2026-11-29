import { html, safeUrl, type Safe } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, layout, mins, pctText, dt, TEAMS } from './layout.js';
import { canEditTeam, canExportTeam, canViewTeam, canReadTask } from '../services/auth.js';
import { dayMetricsFor, listPeople, personTasks, teamDay, asanaUserNames, scheduleFor, type Person, type RecordRow } from '../services/team.js';
import { activeTimer } from '../services/sessions.js';
import { previousWorkday } from '../lib/schedule.js';
import { addDays, isDateString, localDateOf, parseHHMM, zonedToUtc, daysBetween, formatLocalTime } from '../lib/time.js';
import { parseDuration } from '../lib/duration.js';
import { FIELD_GIDS } from '../asana/defaults.js';
import type { PersonDayMetrics } from '../lib/metrics.js';
import { REASON_AR } from './i18n.js';
import { q } from '../db.js';
import { toCsv } from '../lib/csv.js';

export const todayLocal = (ctx: Ctx) => localDateOf(ctx.nowMs, ctx.settings.schedule.timezone);
export const dateParam = (ctx: Ctx, name: string, fallback: string) => { const v = ctx.query.get(name); return isDateString(v) ? v : fallback; };

export function requireTeam(ctx: Ctx, team: string) {
  if (!(TEAMS as readonly string[]).includes(team)) throw new HttpError(404, 'unknown team');
  if (!ctx.principal || !canViewTeam(ctx.principal, team)) throw new HttpError(403, 'forbidden');
}

function dayNotice(ctx: Ctx, team: string, date: string, m: PersonDayMetrics | undefined): Safe {
  const s = ctx.settings.schedule;
  const prev = previousWorkday(date, s);
  const link = html` <a class="btn small" href="/team/${team}?date=${prev}">${ctx.t('prevWorkday')} (${prev})</a>`;
  if (!m) return html``;
  if (m.dayState === 'before_shift') return html`<p class="notice">${ctx.t('beforeShift', { start: s.shiftStart })}${link}</p>`;
  if (m.dayState === 'non_workday') return html`<p class="notice">${ctx.t('nonWorkday')}${link}</p>`;
  if (m.dayState === 'future') return html`<p class="notice">${ctx.t('future')}</p>`;
  return html``;
}

const timerCell = (ctx: Ctx, m: PersonDayMetrics) => m.running
  ? html`<span class="running">● ${ctx.t('running')} <span data-timer-since="${m.running.since}" data-timer-base="0">…</span>${m.running.taskName ? html` · ${m.running.taskName}` : ''}</span>` : '';

export async function teamPage(ctx: Ctx, team: string): Promise<Reply> {
  requireTeam(ctx, team);
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const today = todayLocal(ctx);
  const date = dateParam(ctx, 'date', today);
  const asOfRaw = ctx.query.get('asof') ?? '';
  const asOfMin = asOfRaw ? parseHHMM(asOfRaw) : null;
  const asOfMs = asOfMin === null ? null : zonedToUtc(date, asOfMin, ctx.settings.schedule.timezone);
  const rows = await teamDay(ctx.source, team, date, asOfMs, p, ctx.settings.schedule, ctx.nowMs);
  const { t } = ctx;
  const first = rows[0]?.metrics;
  const body = html`
  <h1>${t(team as 'data')}</h1>
  <form class="filters" method="get">
    <label>${t('date')} <input type="date" name="date" value="${date}" max="${addDays(today, 30)}"></label>
    <label>${t('asOf')} <input type="time" name="asof" value="${asOfRaw}"></label>
    <button>${t('apply')}</button> <a class="btn small" href="/team/${team}">${t('today')}</a>
    ${canExportTeam(p, team) ? html`<a class="btn small" href="/export.csv?team=${team}&from=${date}&to=${date}">${t('exportCsv')}</a>` : ''}
  </form>
  <section id="team-${team}" data-live-region>
  ${dayNotice(ctx, team, date, first)}
  ${rows.length === 0 ? html`<p>${t('noData')}</p>` : html`
  <table class="grid team">
    <thead><tr><th>${t('person')}</th><th>${t('scheduled')}</th><th>${t('recorded')}</th><th>${t('occupancy')}</th><th>${t('loggedRatio')}</th>
      <th>${t('worked')}</th><th>${t('completed')}</th><th>${t('lastVerified')}</th><th>${t('lastTask')}</th><th>${t('idle')}</th><th>${t('uncovered')}</th></tr></thead>
    <tbody>${rows.map(({ person, metrics: m }) => html`<tr data-person="${person.id}">
      <td data-label="${t('person')}"><a href="/team/${team}/person/${person.id}?from=${date}&to=${date}">${person.display_name}</a> ${timerCell(ctx, m)}</td>
      <td data-label="${t('scheduled')}">${mins(ctx, m.scheduledMinutes)}</td>
      <td data-label="${t('recorded')}" class="rec">${mins(ctx, m.recordedMinutes)}</td>
      <td data-label="${t('occupancy')}">${pctText(m.occupancyPct)} <small>(${mins(ctx, m.verifiedMinutes)})</small></td>
      <td data-label="${t('loggedRatio')}">${m.loggedRatioApplicable ? html`${pctText(m.loggedRatioPct)} <small>${mins(ctx, m.durationOnlyMinutes)} duration-only</small>` : html`<small>${t('notApplicable')}</small>`}</td>
      <td data-label="${t('worked')}">${m.tasksWorkedOn}</td>
      <td data-label="${t('completed')}">${m.tasksCompleted}</td>
      <td data-label="${t('lastVerified')}">${m.lastVerifiedAt ? formatLocalTime(m.lastVerifiedAt, ctx.settings.schedule.timezone) : '—'}</td>
      <td data-label="${t('lastTask')}">${m.lastTask ?? '—'}</td>
      <td data-label="${t('idle')}">${mins(ctx, m.idleMinutes)}</td>
      <td data-label="${t('uncovered')}" class="${m.uncoveredMinutes > 0 ? 'warn' : ''}">${mins(ctx, m.uncoveredMinutes)}</td>
    </tr>`)}</tbody>
  </table>`}
  </section>`;
  return { body: layout(ctx, t(team as 'data'), body) };
}

function fieldDisplay(task: { custom_fields: { gid: string; display_value?: string | null; text_value?: string | null; enum_value?: { name?: string } | null }[] }, gid: string): string | null {
  const f = task.custom_fields.find((x) => x.gid === gid);
  return f ? (f.text_value ?? f.enum_value?.name ?? f.display_value ?? null) : null;
}

export function recordsTable(ctx: Ctx, records: RecordRow[], names: Map<string, string>): Safe {
  const { t } = ctx;
  if (!records.length) return html`<p class="muted">${t('noData')}</p>`;
  return html`<table class="grid records"><thead><tr><th>${t('source')}</th><th>${t('rawTotal')}</th><th>${t('parsed')}</th><th>${t('rawStart')}</th><th>${t('rawEnd')}</th>
    <th>${t('interval')}</th><th>${t('discrepancy')}</th><th>${t('date')}</th><th>${t('enteredBy')}</th><th>${t('owner')}</th><th>${t('counted')}</th></tr></thead><tbody>
    ${records.map((r) => html`<tr class="${r.countable ? '' : 'nc'}" data-record="${r.record_key}">
      <td data-label="${t('source')}">${r.kind === 'asana_native' ? 'Asana time entry' : 'Total time'}${r.field_gid ? html`<br><small>field ${r.field_gid}</small>` : ''}</td>
      <td data-label="${t('rawTotal')}"><code class="raw">${r.raw_total === null ? '∅ (blank)' : JSON.stringify(r.raw_total)}</code></td>
      <td data-label="${t('parsed')}" class="parsed">${r.duration_minutes === null ? `— (${r.parse_status})` : `${r.duration_minutes} ${t('minutes')} = ${mins(ctx, r.duration_minutes)}`}</td>
      <td data-label="${t('rawStart')}"><code>${r.raw_start ?? '∅'}</code></td>
      <td data-label="${t('rawEnd')}"><code>${r.raw_end ?? '∅'}</code></td>
      <td data-label="${t('interval')}">${r.interval_minutes === null ? '—' : `${r.interval_minutes} ${t('minutes')}`}</td>
      <td data-label="${t('discrepancy')}" class="${r.discrepancy_minutes ? 'warn' : ''}">${r.discrepancy_minutes === null ? '—' : `${r.discrepancy_minutes > 0 ? '+' : ''}${r.discrepancy_minutes} ${t('minutes')}`}</td>
      <td data-label="${t('date')}">${r.work_date ?? '—'} <small>${r.date_source ?? ''}</small></td>
      <td data-label="${t('enteredBy')}">${r.person_gid ? names.get(r.person_gid) ?? r.person_gid : '—'} <small>${r.attribution_source ?? ''}</small></td>
      <td data-label="${t('owner')}">${r.owner_gid ? names.get(r.owner_gid) ?? r.owner_gid : '—'}</td>
      <td data-label="${t('counted')}">${r.countable ? html`<span class="ok">✓ ${t('counted')}</span>` : html`<span class="bad">✗ ${t('notCounted')}</span>`}
        <br><small class="reason" data-reason="${r.reason_code}">${ctx.lang === 'ar' ? REASON_AR[r.reason_code] ?? r.reason_detail : r.reason_detail}</small></td>
    </tr>`)}</tbody></table>`;
}

export async function personPage(ctx: Ctx, team: string, personId: number): Promise<Reply> {
  requireTeam(ctx, team);
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const person = (await listPeople(team)).find((x) => x.id === personId);
  if (!person) throw new HttpError(404, 'not found');
  const today = todayLocal(ctx);
  let from = dateParam(ctx, 'from', dateParam(ctx, 'date', today));
  let to = dateParam(ctx, 'to', from);
  if (to < from) [from, to] = [to, from];
  if (daysBetween(from, to).length > 62) to = addDays(from, 61);
  const tz = ctx.settings.schedule.timezone;
  const { data, tasks, allRecords } = await personTasks(ctx.source, person, from, to, p, tz);
  const names = await asanaUserNames(ctx.source);
  const { t } = ctx;
  const days = daysBetween(from, to).map((d) => dayMetricsFor(person, d, data, ctx.settings.schedule, ctx.nowMs, null));
  const isSelf = p.person_id === person.id;
  const canEdit = canEditTeam(p, team);
  const timer = isSelf || canEdit ? await activeTimer(ctx.source, person.id) : null;
  const choices = await q<{ gid: string; name: string }>(`select gid, name from asana_tasks where source = $1 and not deleted and assignee_gid = $2 and (not completed or completed_at > now() - interval '14 days') order by modified_at desc nulls last limit 50`, [ctx.source, person.asana_user_gid]);
  const readableChoices = choices; // assignee's own tasks; access is re-checked on save
  const completedCount = new Set(data.completed.map((c) => c.gid)).size;
  const workedGids = new Set<string>([...data.records.filter((r) => r.countable && (r.duration_minutes ?? 0) > 0).map((r) => r.task_gid), ...data.sessions.filter((s) => s.task_gid).map((s) => s.task_gid as string)]);

  const timerBox = isSelf || canEdit ? html`<section class="card" id="timer-box" data-live-region>
    <h2>${t('timer')}</h2>
    ${timer ? html`<p class="${timer.state}">${timer.state === 'running' ? html`● ${t('running')}` : t('pause')}: <b data-timer-since="${timer.open_since ? timer.open_since.getTime() : ''}" data-timer-base="${Math.round(timer.closed_ms)}">…</b> ${timer.task_name ?? ''}</p>` : ''}
    <form method="post" action="/api/timer" class="row">${csrfField(ctx)}
      <input type="hidden" name="person_id" value="${person.id}"><input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search}">
      ${!timer ? html`<select name="task_gid" aria-label="${t('task')}"><option value="">—</option>${readableChoices.map((c) => html`<option value="${c.gid}">${c.name}</option>`)}</select>
        <input name="note" placeholder="${t('note')}"><button name="action" value="start">${t('start')}</button>` : ''}
      ${timer?.state === 'running' ? html`<button name="action" value="pause">${t('pause')}</button><button name="action" value="stop">${t('stop')}</button>` : ''}
      ${timer?.state === 'paused' ? html`<button name="action" value="resume">${t('resume')}</button><button name="action" value="stop">${t('stop')}</button>` : ''}
    </form></section>
    <details class="card"><summary>${t('addSession')}</summary>
    <form method="post" action="/api/sessions" class="row">${csrfField(ctx)}
      <input type="hidden" name="person_id" value="${person.id}"><input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search}">
      <select name="task_gid" aria-label="${t('task')}"><option value="">—</option>${readableChoices.map((c) => html`<option value="${c.gid}">${c.name}</option>`)}</select>
      <input type="date" name="date" value="${to}" required><input type="time" name="start" required><input type="time" name="end" required>
      <input name="note" placeholder="${t('note')}"><button>${t('save')}</button></form></details>` : '';
  const idleBox = canEdit ? html`<details class="card"><summary>${t('recordIdle')}</summary>
    <form method="post" action="/api/idle" class="row">${csrfField(ctx)}
      <input type="hidden" name="person_id" value="${person.id}"><input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search}">
      <input type="date" name="date" value="${to}" required><input type="time" name="start" required><input type="time" name="end" required>
      <input name="reason" placeholder="${t('reason')}" required><button>${t('save')}</button></form></details>` : '';

  const body = html`
  <p><a href="/team/${team}?date=${to}">← ${t(team as 'data')}</a></p>
  <h1>${person.display_name}</h1>
  <form class="filters" method="get">
    <label>${t('from')} <input type="date" name="from" value="${from}"></label><label>${t('to')} <input type="date" name="to" value="${to}"></label>
    <button>${t('apply')}</button>
    ${canExportTeam(p, team) ? html`<a class="btn small" href="/export.csv?team=${team}&person=${person.id}&from=${from}&to=${to}">${t('exportCsv')}</a>` : ''}
  </form>
  ${timerBox}${idleBox}
  <section id="person-${person.id}" data-live-region>
  <table class="grid"><thead><tr><th>${t('date')}</th><th>${t('scheduled')}</th><th>${t('recorded')}</th><th>${t('occupancy')}</th><th>${t('loggedRatio')}</th><th>${t('idle')}</th><th>${t('uncovered')}</th></tr></thead>
  <tbody>${days.map((m) => html`<tr><td data-label="${t('date')}">${m.date}</td><td data-label="${t('scheduled')}">${mins(ctx, m.scheduledMinutes)}</td><td data-label="${t('recorded')}">${mins(ctx, m.recordedMinutes)}</td>
    <td data-label="${t('occupancy')}">${pctText(m.occupancyPct)}</td><td data-label="${t('loggedRatio')}">${m.loggedRatioApplicable ? pctText(m.loggedRatioPct) : t('notApplicable')}</td>
    <td data-label="${t('idle')}">${mins(ctx, m.idleMinutes)}</td><td data-label="${t('uncovered')}">${mins(ctx, m.uncoveredMinutes)}</td></tr>`)}</tbody></table>
  <p class="counts"><span class="pill">${t('completed')}: <b id="count-completed">${completedCount}</b></span> <span class="pill">${t('recordedWork')}: <b id="count-worked">${workedGids.size}</b></span></p>
  ${tasks.length === 0 ? html`<p>${t('noData')}</p>` : tasks.map((task) => {
    const recs = allRecords.filter((r) => r.task_gid === task.gid);
    const inRange = data.records.filter((r) => r.task_gid === task.gid && r.countable).reduce((s, r) => s + (r.duration_minutes ?? 0), 0)
      + data.sessions.filter((s) => s.task_gid === task.gid).reduce((s, x) => s + Math.round(((x.ended_at?.getTime() ?? ctx.nowMs) - x.started_at.getTime()) / 60000), 0);
    const est = fieldDisplay(task, FIELD_GIDS.estimatedTime);
    const estParsed = parseDuration(est);
    const notes = data.sessions.filter((s) => s.task_gid === task.gid && s.note);
    const url = safeUrl(task.permalink_url);
    return html`<article class="card task" id="task-${task.gid}">
      <h3>${task.parent_name ? html`<small>${t('subtaskOf')} ${task.parent_name} ›</small><br>` : ''}${task.name}</h3>
      <p class="meta"><span class="pill">${t('status')}: ${fieldDisplay(task, FIELD_GIDS.status) ?? (task.completed ? 'Completed' : 'Open')}${task.completed ? ' ✓' : ''}</span>
        <span class="pill">${t('estimate')}: <code>${est ?? '∅'}</code>${estParsed.minutes !== null ? ` = ${mins(ctx, estParsed.minutes)}` : ''}</span>
        <span class="pill">${t('timeInRange')}: <b>${mins(ctx, inRange)}</b></span>
        <span class="pill">${t('owner')}: ${task.assignee_name ?? '—'}</span>
        ${url ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">${t('openAsana')} ↗</a>` : ''}</p>
      ${recordsTable(ctx, recs, names)}
      <details><summary>${t('description')}</summary><div class="notes">${task.notes?.trim() ? task.notes : '∅'}</div></details>
      ${notes.length ? html`<details open><summary>${t('workNotes')}</summary><ul>${notes.map((n) => html`<li>${dt(ctx, n.started_at)}: ${n.note}</li>`)}</ul></details>` : ''}
    </article>`;
  })}
  <h2>${t('sessions')}</h2>
  ${data.sessions.length === 0 ? html`<p class="muted">${t('noData')}</p>` : html`<table class="grid"><thead><tr><th>${t('source')}</th><th>${t('task')}</th><th>${t('start')}</th><th>${t('stop')}</th><th>${t('note')}</th><th></th></tr></thead><tbody>
    ${data.sessions.map((s) => html`<tr><td>${s.kind}</td><td>${s.readable ? s.task_name ?? '—' : '(restricted task)'}</td><td>${dt(ctx, s.started_at)}</td><td>${s.ended_at ? dt(ctx, s.ended_at) : html`<span class="running">${t('running')}</span>`}</td><td>${s.note ?? ''}</td>
      <td>${s.kind === 'manual' && (isSelf || canEdit) ? html`<form method="post" action="/api/sessions/${s.id}/delete" class="inline">${csrfField(ctx)}<input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search}"><button class="link">✕</button></form>` : ''}</td></tr>`)}
  </tbody></table>`}
  ${data.idle.length ? html`<h2>${t('idle')}</h2><ul>${data.idle.map((i) => html`<li>${dt(ctx, i.started_at)} – ${formatLocalTime(i.ended_at.getTime(), tz)}: ${i.reason} <small>(${i.recorded_by_name})</small></li>`)}</ul>` : ''}
  </section>`;
  return { body: layout(ctx, person.display_name, body) };
}

/** Filtered CSV export for users with editor/admin role on the team. Rows respect project access. */
export async function exportCsv(ctx: Ctx): Promise<Reply> {
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const team = ctx.query.get('team') ?? '';
  requireTeam(ctx, team);
  if (!canExportTeam(p, team)) throw new HttpError(403, 'forbidden');
  const today = todayLocal(ctx);
  const from = dateParam(ctx, 'from', today);
  let to = dateParam(ctx, 'to', from);
  if (daysBetween(from, to).length > 93) to = addDays(from, 92);
  const personId = Number(ctx.query.get('person') ?? '') || null;
  const people: Person[] = (await listPeople(team)).filter((x) => !personId || x.id === personId);
  const names = await asanaUserNames(ctx.source);
  const rows: unknown[][] = [['data_source', 'person', 'date', 'task_gid', 'task', 'parent', 'kind', 'raw_total', 'minutes', 'raw_start', 'raw_end', 'interval_minutes', 'discrepancy_minutes', 'entered_by', 'owner', 'counted', 'reason', 'asana_url']];
  for (const person of people) {
    const { data, tasks, allRecords } = await personTasks(ctx.source, person, from, to, p, ctx.settings.schedule.timezone);
    for (const r of allRecords.filter((x) => x.person_gid === person.asana_user_gid || x.owner_gid === person.asana_user_gid)) {
      if (!canReadTask(p, r.effective_projects)) continue;
      const task = tasks.find((x) => x.gid === r.task_gid);
      rows.push([ctx.source, person.display_name, r.work_date, r.task_gid, r.task_name, task?.parent_name ?? '', r.kind, r.raw_total, r.duration_minutes, r.raw_start, r.raw_end, r.interval_minutes, r.discrepancy_minutes,
        r.person_gid ? names.get(r.person_gid) ?? r.person_gid : '', r.owner_gid ? names.get(r.owner_gid) ?? r.owner_gid : '', r.countable ? 'yes' : 'no', r.reason_detail, task?.permalink_url ?? '']);
    }
    for (const s of data.sessions) {
      const tz = scheduleFor(ctx.settings.schedule, person).timezone;
      rows.push([ctx.source, person.display_name, localDateOf(s.started_at.getTime(), tz), s.readable ? s.task_gid : '', s.readable ? s.task_name : '(restricted task)', '', `app_${s.kind}`, '',
        Math.round(((s.ended_at?.getTime() ?? ctx.nowMs) - s.started_at.getTime()) / 60000), formatLocalTime(s.started_at.getTime(), tz), s.ended_at ? formatLocalTime(s.ended_at.getTime(), tz) : 'running', '', '', person.display_name, '', 'yes', s.note ?? '', '']);
    }
  }
  return { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="digitell-${team}-${from}_${to}.csv"` }, body: toCsv(rows) };
}

