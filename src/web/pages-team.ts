import { html, safeUrl, type Safe } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, layout, mins, pctText, dt, TEAMS, coverageBanner } from './layout.js';
import { canApproveTeam, canEditTeam, canExportTeam, canViewTeam, canReadTask, canRecordFor } from '../services/auth.js';
import { dayMetricsFor, listPeople, personTasks, teamDay, teamRange, asanaUserNames, scheduleFor, type Person, type RecordRow } from '../services/team.js';
import { reviewData } from '../services/review.js';
import { activeTimer } from '../services/sessions.js';
import { previousWorkday } from '../lib/schedule.js';
import { addDays, isDateString, localDateOf, parseHHMM, zonedToUtc, daysBetween, formatLocalTime, formatClock } from '../lib/time.js';
import { parseDuration, estimateVerdict } from '../lib/duration.js';
import { FIELD_GIDS } from '../asana/defaults.js';
import type { PersonDayMetrics } from '../lib/metrics.js';
import { REASON_AR } from './i18n.js';
import { q } from '../db.js';
import { toCsv } from '../lib/csv.js';
import { randomBytes } from 'node:crypto';
import { apiForUser, editableFields, enumOptions, type EnumOption } from '../services/task-edit.js';
import { loadProjectConfigs } from '../asana/sync.js';
import { oauthConfigured, userConnection } from '../asana/oauth.js';
import type { AsanaCustomField } from '../asana/normalize.js';
import { parseWorkLog, rangesTotalMinutes } from '../lib/time-ranges.js';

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

/** "On leave" for a person's day, with the button to record it or take it back for those who may. */
function leaveControl(ctx: Ctx, person: { id: number; team_slug: string | null }, date: string, onLeave: boolean): Safe {
  const p = ctx.principal as NonNullable<Ctx['principal']>; const { t } = ctx;
  const may = canRecordFor(p, person.team_slug);
  const form = may ? html`<form method="post" action="/api/leave" class="inline leaveform">${csrfField(ctx)}<input type="hidden" name="person_id" value="${person.id}"><input type="hidden" name="date" value="${date}">
    <input type="hidden" name="on" value="${onLeave ? '0' : '1'}"><input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search}"><button class="link">${onLeave ? t('leaveUndo') : t('leaveMark')}</button></form>` : '';
  return html`${onLeave ? html`<span class="chip leave">${t('onLeave')}</span>` : ''}${form}${may ? html` · <a class="link brkadd" href="/breaks?person=${person.id}&date=${date}#add">${t('breakMark')}</a>` : ''}`;
}

/** Under the day bar: the break taken that day against the allowance, and what was outside the rule. */
function breakNote(ctx: Ctx, m: PersonDayMetrics): Safe {
  const { t } = ctx;
  if (!m.breakCount) return html``;
  const clockOf = (min: number) => html`<bdi dir="ltr">${formatClock(min)}</bdi>`;
  const warn: Safe[] = [
    ...(m.breakOverMinutes ? [html`${t('breakOverShort', { m: mins(ctx, m.breakOverMinutes) })}`] : []),
    ...(m.breakEarly ? [html`${t('breakEarlyWord')} ${clockOf(m.breakNotBeforeMinutes)}`] : []),
    ...(m.breakLate ? [html`${t('breakLateWord')} ${clockOf(m.breakBackByMinutes)}`] : []),
  ];
  return html`<small class="brknote">${t('breakWord')} × ${m.breakCount}: ${mins(ctx, m.breakMinutes)} ${t('outOf')} ${mins(ctx, m.breakAllowanceMinutes)}${warn.map((w) => html` <span class="brkwarn">⚠ ${w}</span>`)}</small>`;
}

/** Idle for the day, and — today, during the shift — what the person is doing right now. */
function idleCell(ctx: Ctx, m: PersonDayMetrics): Safe {
  const { t } = ctx; const tz = ctx.settings.schedule.timezone;
  if (m.onLeave || !m.fullShiftMinutes || m.dayState === 'future' || m.dayState === 'before_shift') return html`—`;
  const clockAt = (ms: number) => html`<bdi dir="ltr">${formatLocalTime(ms, tz)}</bdi>`;
  const n = m.idleNow;
  // one line each, cut with "…" when long (the full text is in the tooltip), so the day bar keeps its width
  const now = !n ? '' : n.state === 'working' ? html`<small class="idlenow ok">${t('idleWorking')}${n.taskName ? ':' : ''}</small>${n.taskName ? html`<small class="idlenow ok clip" dir="auto" data-tip="${n.taskName}">${n.taskName}</small>` : ''}`
    : n.state === 'on_break' ? html`<small class="idlenow brk clip">${t('idleOnBreak')} ${clockAt(n.until)}</small>`
      : html`<small class="idlenow clip${n.minutes >= 30 ? ' hot' : ''}">${t('idleNowWord')}: <b>${mins(ctx, n.minutes)}</b></small><small class="idlenow since" data-tip="${t(`idleTip_${n.after}` as 'idleTip_task')}${n.taskName ? `\n${n.taskName}` : ''}">${t(`idleAfter_${n.after}` as 'idleAfter_task')} · ${clockAt(n.since)}</small>`;
  return html`<b>${mins(ctx, m.idleTotalMinutes)}</b>${now}`;
}

/** "8 of 10 counted", and the ones that are not as a count that opens them with what is wrong. */
function countedCell(ctx: Ctx, c: { counted: number; notCounted: number } | undefined, link: string): Safe {
  const { t } = ctx;
  if (!c || c.counted + c.notCounted === 0) return html`—`;
  return html`<span class="nw">${t('countedOf', { n: String(c.counted), of: String(c.counted + c.notCounted) })}</span>${c.notCounted
    ? html`<br><a class="chip fix" href="${link}" data-tip="${t('notCountedTip')}">${c.notCounted} ${t('notCountedWord')}</a>` : html` <span class="ok">✓</span>`}`;
}

/** The earliest left edge among several people's day bars (someone may have started before the shift). */
export const sharedAxis = (list: (PersonDayMetrics | undefined)[]): number | undefined => {
  const starts = list.map((m) => m?.timeline?.start).filter((v): v is number => typeof v === 'number');
  return starts.length ? Math.min(...starts) : undefined;
};

/**
 * The person's day from the start of the shift to midnight. Each span of work is its own segment: pointing at it
 * names the task and its times (see app.js), clicking it opens the task here. Shift time with nothing recorded is
 * "no data"; nothing is assumed to be a break.
 */
export function timeline(ctx: Ctx, m: PersonDayMetrics | undefined, axisStart?: number): Safe {
  const tl0 = m?.timeline; const tz = ctx.settings.schedule.timezone; const { t } = ctx;
  if (!m || !tl0) return html`<small class="muted">${t('nonWorkday')}</small>`;
  // every bar in one table shares the same left edge, so the same hour sits under the same hour in each row
  const tl = { ...tl0, start: Math.min(tl0.start, axisStart ?? tl0.start) };
  const span = tl.end - tl.start; const x = (ms: number) => Math.max(0, Math.min(1000, Math.round(((ms - tl.start) / span) * 1000)));
  const hm = (ms: number) => formatLocalTime(ms, tz);
  const box = (cls: string, i: { start: number; end: number }, tip: string | null) => html`<rect class="${cls}" x="${x(i.start)}" width="${Math.max(3, x(i.end) - x(i.start))}" height="16"${tip ? html` data-tip="${tip}"` : ''}/>`;
  const when = (i: { start: number; end: number }) => `${hm(i.start)}–${hm(i.end)} · ${mins(ctx, Math.round((i.end - i.start) / 60000))}`;
  const shiftEnd = Math.min(tl.shiftEnd, tl.end);
  const work = tl.segments.map((sg) => {
    const base = sg.loose ? `${sg.taskName ?? ''}\n${mins(ctx, sg.loose)} ${t('within')} ${hm(sg.start)}–${hm(sg.end)}` : `${sg.taskName ?? t('verifiedTime')}\n${when(sg)}`;
    const tip = sg.overPct ? `${base}\n⏱ ${t('overEstimate')} +${sg.overPct}% — ${t('needsApproval')}` : base;
    const r = box(`${sg.loose ? 'v loose' : sg.start >= shiftEnd ? 'v late' : 'v'}${sg.overPct ? ' over' : ''}`, sg, tip);
    return sg.taskGid && sg.taskName !== '(restricted task)' ? html`<a href="/tasks/${sg.taskGid}" aria-label="${tip}">${r}</a>` : r;
  });
  const lacks = (list: string[] | undefined) => (list?.length ? `\n⚠ ${t('missingBeforeStart')}: ${list.map((k) => t(`miss_${k}` as 'miss_estimate')).join('، ')}` : '');
  const planned = tl.planned.map((pl) => {
    const tip = `${t('inProgress')}: ${pl.taskName}\n${t('estimated')} ${mins(ctx, pl.minutes)} · ${hm(pl.start)}–${hm(pl.end)}${lacks(pl.missing)}`;
    // something it should have had before starting is missing: bright striped orange instead of plain amber
    const r = pl.missing?.length ? html`<rect class="pb" fill="url(#tl-hatch)" x="${x(pl.start)}" width="${Math.max(3, x(pl.end) - x(pl.start))}" height="16" data-tip="${tip}" data-missing="${pl.missing.join(',')}"/>` : box('p', pl, tip);
    return html`<a href="/tasks/${pl.taskGid}" aria-label="${tip}">${r}</a>`;
  });
  const unplaced = m.inProgress.filter((pl) => !tl.planned.some((x) => x.taskGid === pl.taskGid));
  const after = html`<rect class="ah" x="${x(shiftEnd)}" width="${1000 - x(shiftEnd)}" height="16"/>`;
  const future = tl.cutoff < shiftEnd ? html`<rect class="fut" x="${x(Math.max(tl.cutoff, tl.start))}" width="${x(shiftEnd) - x(Math.max(tl.cutoff, tl.start))}" height="16"/>` : '';
  // breaks really recorded: purple, on top of whatever the day's spans say (a Start→End often runs across a break)
  const breaks = tl.breaks.map((b) => {
    const warn = [b.early ? `${t('breakEarlyWord')} ${formatClock(m.breakNotBeforeMinutes)}` : '', b.late ? `${t('breakLateWord')} ${formatClock(m.breakBackByMinutes)}` : '',
      b.over ? t('breakOverTip', { a: mins(ctx, m.breakAllowanceMinutes), m: mins(ctx, m.breakMinutes) }) : ''].filter(Boolean).map((w) => `⚠ ${w}`);
    return box(warn.length ? 'brk bad' : 'brk', b, [t('breakWord'), when(b), ...warn].join('\n'));
  });
  const now = ctx.nowMs > tl.start && ctx.nowMs < tl.end ? html`<rect class="now" x="${x(ctx.nowMs)}" width="3" height="16"/>` : '';
  const mid = Math.round(x(shiftEnd) / 50) * 5; // position of the shift-end tick, to the nearest 5%
  return html`<svg class="tl" viewBox="0 0 1000 16" preserveAspectRatio="none" role="img" aria-label="${t('occupancy')} ${m.occupancyPct ?? 0}%">
    <rect class="bg" width="1000" height="16"/>${after}${future}${tl.gaps.map((g) => box('nd', g, `${t('noDataTime')}\n${when(g)}`))}${tl.idle.map((g) => box('i', g, `${t('idle')}\n${when(g)}`))}${planned}${work}${breaks}${now}</svg>
    <div class="tlticks"><span>${hm(tl.start)}</span>${mid > 8 && mid < 92 ? html`<span class="mid p${mid}">${hm(shiftEnd)}</span>` : ''}<span>${hm(tl.end)}</span></div>
    ${tl.beforeStartMinutes ? html`<small class="tlearly" data-before-start="${tl.beforeStartMinutes}">${t('beforeAxis')} <bdi dir="ltr">${hm(tl.start)}</bdi>: <b>${mins(ctx, tl.beforeStartMinutes)}</b></small>` : ''}
    ${unplaced.length ? html`<div class="inprog">${unplaced.map((pl) => html`<a class="chip ${pl.missing?.length ? 'progbad' : 'prog'}" href="/tasks/${pl.taskGid}" data-missing="${(pl.missing ?? []).join(',')}" data-tip="${t('inProgress')}: ${pl.taskName}\n${pl.minutes === null ? t('noEstimate') : `${t('estimated')} ${mins(ctx, pl.minutes)}`}${pl.since ? `\n⚠ ${t('inProgressSince', { d: pl.since })}` : ''}${lacks(pl.missing)}">${pl.since ? '⏳ ' : ''}${pl.taskName}</a>`)}</div>` : ''}`;
}

const timerCell = (ctx: Ctx, m: PersonDayMetrics) => m.running
  ? html`<span class="running">● ${ctx.t('running')} <span data-timer-since="${m.running.since}" data-timer-base="0">…</span>${m.running.taskName ? html` · ${m.running.taskName}` : ''}</span>` : '';

/** from/to with quick choices; `date` is kept as a single-day shortcut for old links. */
export function rangeParams(ctx: Ctx) {
  const today = todayLocal(ctx);
  const single = ctx.query.get('date');
  let from = dateParam(ctx, 'from', isDateString(single) ? single : today);
  let to = dateParam(ctx, 'to', isDateString(single) && !ctx.query.get('from') ? single : from);
  if (to < from) [from, to] = [to, from];
  if (daysBetween(from, to).length > 62) to = addDays(from, 61);
  return { today, yesterday: addDays(today, -1), from, to, single: from === to };
}

export function rangeFilter(ctx: Ctx, base: string, r: ReturnType<typeof rangeParams>, extra: Safe = html``): Safe {
  const { t } = ctx;
  const is = (a: string, b: string) => (r.from === a && r.to === b ? 'on' : '');
  return html`<form class="filters" method="get">
    <span class="quick"><a class="btn small ghost ${is(r.today, r.today)}" href="${base}?from=${r.today}&to=${r.today}">${t('today')}</a>
      <a class="btn small ghost ${is(r.yesterday, r.yesterday)}" href="${base}?from=${r.yesterday}&to=${r.yesterday}">${t('yesterday')}</a></span>
    <label>${t('from')} <input type="date" name="from" value="${r.from}"></label>
    <label>${t('to')} <input type="date" name="to" value="${r.to}"></label>
    ${extra}<button>${t('apply')}</button></form>`;
}

export async function teamPage(ctx: Ctx, team: string): Promise<Reply> {
  requireTeam(ctx, team);
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const r = rangeParams(ctx);
  const asOfRaw = r.single ? ctx.query.get('asof') ?? '' : '';
  const asOfMin = asOfRaw ? parseHHMM(asOfRaw) : null;
  const tz = ctx.settings.schedule.timezone;
  const { t } = ctx;
  const head = html`<h1>${t(team as 'data')}</h1>
    ${rangeFilter(ctx, `/team/${team}`, r, html`${r.single ? html`<label>${t('asOf')} <input type="time" name="asof" value="${asOfRaw}"></label>` : ''}`)}
    ${canExportTeam(p, team) ? html`<p><a class="btn small" href="/export.csv?team=${team}&from=${r.from}&to=${r.to}">${t('exportCsv')}</a></p>` : ''}
    ${coverageBanner(ctx)}`;
  if (r.single) {
    const asOfMs = asOfMin === null ? null : zonedToUtc(r.from, asOfMin, tz);
    const rows = await teamDay(ctx.source, team, r.from, asOfMs, p, ctx.settings.schedule, ctx.nowMs);
    const axis = sharedAxis(rows.map((x) => x.metrics));
    const ts = await teamSummary(ctx, team, r);
    const body = html`${head}
    <section id="team-${team}" data-live-region>
    ${kpiTiles(ctx, { ...ts.sum, needsFix: ts.needsFix, needsApproval: ts.needsApproval, awaiting: ts.awaiting, awaitingMinutes: ts.awaitingMinutes }, r, `from=${r.from}&to=${r.to}&team=${team}`)}
    ${dayNotice(ctx, team, r.from, rows[0]?.metrics)}
    ${rows.length === 0 ? html`<p>${t('noData')}</p>` : html`
    <div class="legend2"><span class="lv">${t('workedTime')}</span><span class="lo">${t('overEstimate')}</span><span class="lw">${t('looseSpan')}</span><span class="li">${t('idle')}</span><span class="lk">${t('breakWord')}</span><span class="lkb">${t('breakBad')}</span><span class="ln">${t('noDataTime')}</span><span class="lp">${t('inProgress')} · ${t('estimated')}</span><span class="lf">${t('inProgressFlag')}</span><span class="lh">${t('tlHint')}</span></div>
    <table class="grid team">
      <thead><tr><th>${t('person')}</th><th>${t('dayLine')}</th><th>${t('workedTime')}</th><th>${t('tillNow')}</th><th>${t('ofTarget', { h: targetHours(ctx) })}</th><th>${t('idleCol')}</th>
        <th data-tip="${t('worked')} / ${t('completed')}">${t('pmTasks')}</th><th>${t('overEstimate')}</th><th>${t('lastWork')}</th></tr></thead>
      <tbody>${rows.map(({ person, metrics: m }) => html`<tr data-person="${person.id}">
        <td data-label="${t('person')}"><a class="pname" href="/team/${team}/person/${person.id}?from=${r.from}&to=${r.to}">${person.display_name}</a> ${timerCell(ctx, m)}<br><span data-leave="${m.onLeave ? '1' : '0'}">${leaveControl(ctx, person, r.from, m.onLeave)}</span></td>
        <td data-label="${t('dayLine')}" class="tlcell" data-breaks="${m.breakCount}" data-break-over="${m.breakOverMinutes}" data-break-flags="${[m.breakEarly ? 'early' : '', m.breakLate ? 'late' : ''].filter(Boolean).join(',')}">${timeline(ctx, m, axis)}${breakNote(ctx, m)}</td>
        <td data-label="${t('workedTime')}" class="rec">${mins(ctx, m.recordedMinutes)}${m.targetMinutes > 0 && m.recordedMinutes > m.fullShiftMinutes + 60 ? html`<br><small class="warnc">⚠ ${t('overShift')}</small>` : ''}${m.loggedRatioApplicable ? html`<br><small>${mins(ctx, m.durationOnlyMinutes)} ${t('noTimes')}</small>` : ''}</td>
        <td data-label="${t('tillNow')}" class="num" data-till-now="${m.expectedSoFarMinutes}">${m.onLeave ? html`<small>${t('onLeave')}</small>` : m.targetMinutes ? share(ctx, m.tillNowPct, m.expectedSoFarMinutes) : '—'}</td>
        <td data-label="${t('ofTarget', { h: targetHours(ctx) })}" class="num" data-remaining="${m.remainingMinutes}">${m.targetMinutes ? html`<b>${pctText(m.ofTargetPct)}</b><br><small>${t('remaining')}: ${mins(ctx, m.remainingMinutes)}</small>` : '—'}${m.idleMinutes ? html`<br><small>${t('idle')}: ${mins(ctx, m.idleMinutes)}</small>` : ''}</td>
        <td data-label="${t('idleCol')}" class="num" data-idle-total="${m.idleTotalMinutes}" data-idle-state="${m.idleNow?.state ?? ''}">${idleCell(ctx, m)}</td>
        <td data-label="${t('pmTasks')}" data-counted="${ts.counts.get(person.id)?.counted ?? 0}" data-not-counted="${ts.counts.get(person.id)?.notCounted ?? 0}"><span class="nw muted" data-tip="${t('worked')} / ${t('completed')}">${m.tasksWorkedOn} / ${m.tasksCompleted}</span><br>${countedCell(ctx, ts.counts.get(person.id), `/review?from=${r.from}&to=${r.to}&team=${team}&person=${person.id}&only=notcounted#issues`)}</td>
        <td data-label="${t('overEstimate')}" data-over="${m.overEstimate.length}">${m.overEstimate.length ? html`<a class="chip over" href="/review?from=${r.from}&to=${r.to}&team=${team}&person=${person.id}&only=approval#issues" data-tip="${m.overEstimate.map((o) => `${o.taskName}: ${mins(ctx, o.minutes)} / ${mins(ctx, o.estimate)} (+${o.pct}%)`).join('\n')}">${m.overEstimate.length}</a>` : html`<span class="ok">✓</span>`}</td>
        <td data-label="${t('lastWork')}">${m.lastVerifiedAt ? html`<b><bdi dir="ltr">${formatLocalTime(m.lastVerifiedAt, tz)}</bdi></b>` : '—'}${m.lastTask ? html`<small class="clip" dir="auto" data-tip="${m.lastTask}">${m.lastTask}</small>` : ''}</td>
      </tr>`)}</tbody>
    </table>`}
    </section>`;
    return { body: layout(ctx, t(team as 'data'), body) };
  }
  const rs = await teamSummary(ctx, team, r);
  const rows = rs.rows;
  const body = html`${head}
  <section id="team-${team}" data-live-region>
  ${kpiTiles(ctx, { ...rs.sum, needsFix: rs.needsFix, needsApproval: rs.needsApproval, awaiting: rs.awaiting, awaitingMinutes: rs.awaitingMinutes }, r, `from=${r.from}&to=${r.to}&team=${team}`)}
  <p class="muted">${t('rangeNote')}: ${r.from} → ${r.to}</p>
  ${rows.length === 0 ? html`<p>${t('noData')}</p>` : html`
  <table class="grid team">
    <thead><tr><th>${t('person')}</th><th>${t('workedTime')}</th><th>${t('tillNow')}</th><th>${t('ofTarget', { h: targetHours(ctx) })}</th>
      <th>${t('idleCol')}</th><th>${t('worked')}</th><th>${t('completed')}</th><th>${t('countedCol')}</th><th>${t('overEstimate')}</th><th>${t('lastWork')}</th><th>${t('lastTask')}</th></tr></thead>
    <tbody>${rows.map((x) => html`<tr data-person="${x.person.id}">
      <td data-label="${t('person')}"><a href="/team/${team}/person/${x.person.id}?from=${r.from}&to=${r.to}">${x.person.display_name}</a>${x.total.leaveDays ? html`<br><span class="chip leave">${t('onLeave')} × ${x.total.leaveDays}</span>` : ''}</td>
      <td data-label="${t('workedTime')}" class="rec">${mins(ctx, x.total.recorded)}</td>
      <td data-label="${t('tillNow')}" class="num">${x.total.expected ? share(ctx, x.total.tillNowPct, x.total.expected) : '—'}</td>
      <td data-label="${t('ofTarget', { h: targetHours(ctx) })}" class="num">${x.total.target ? html`<b>${pctText(x.total.ofTargetPct)}</b><br><small>${t('outOf')} ${mins(ctx, x.total.target)} · ${t('remaining')}: ${mins(ctx, x.total.remaining)}</small>` : '—'}</td>
      <td data-label="${t('idleCol')}" class="num" data-idle-total="${x.total.idleTotal}"><b>${mins(ctx, x.total.idleTotal)}</b></td>
      <td data-label="${t('worked')}">${x.tasksWorked}</td>
      <td data-label="${t('completed')}">${x.tasksCompleted}</td>
      <td data-label="${t('countedCol')}" data-counted="${rs.counts.get(x.person.id)?.counted ?? 0}" data-not-counted="${rs.counts.get(x.person.id)?.notCounted ?? 0}">${countedCell(ctx, rs.counts.get(x.person.id), `/review?from=${r.from}&to=${r.to}&team=${team}&person=${x.person.id}&only=notcounted#issues`)}</td>
      <td data-label="${t('overEstimate')}">${x.total.over ? html`<a class="chip over" href="/review?from=${r.from}&to=${r.to}&team=${team}&person=${x.person.id}&only=approval#issues">${x.total.over}</a>` : html`<span class="ok">✓</span>`}</td>
      <td data-label="${t('lastWork')}">${x.lastVerifiedAt ? dt(ctx, x.lastVerifiedAt) : '—'}</td>
      <td data-label="${t('lastTask')}">${x.lastTask ?? '—'}</td>
    </tr>`)}</tbody>
  </table>`}
  </section>`;
  return { body: layout(ctx, t(team as 'data'), body) };
}

/** Overview: one card per team, people who need attention, and a like-for-like team comparison. */
/** One team's figures for a period: per person, the team's totals, and what needs fixing, approval or a decision. */
async function teamSummary(ctx: Ctx, team: string, r: { from: string; to: string }) {
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const rows = await teamRange(ctx.source, team, r.from, r.to, p, ctx.settings.schedule, ctx.nowMs);
  const review = await reviewData(ctx.source, p, ctx.settings.schedule, { from: r.from, to: r.to, team, nowMs: ctx.nowMs, warnMinutes: ctx.settings.discrepancyWarnMinutes });
  const sum = rows.reduce((a, x) => ({ scheduled: a.scheduled + x.total.scheduled, recorded: a.recorded + x.total.recorded, verified: a.verified + x.total.verified, idle: a.idle + x.total.idle, uncovered: a.uncovered + x.total.uncovered, idleTotal: a.idleTotal + x.total.idleTotal,
    completed: a.completed + x.tasksCompleted, worked: a.worked + x.tasksWorked, durationOnly: a.durationOnly + x.total.durationOnly, target: a.target + x.total.target, expected: a.expected + x.total.expected, remaining: a.remaining + x.total.remaining }),
  { scheduled: 0, recorded: 0, verified: 0, idle: 0, uncovered: 0, idleTotal: 0, completed: 0, worked: 0, durationOnly: 0, target: 0, expected: 0, remaining: 0 });
  const fix = new Map(review.summary.map((s) => [s.person.id, s.needsFix]));
  const over = new Map(review.summary.map((s) => [s.person.id, s.needsApproval]));
  const counts = new Map(review.summary.map((s) => [s.person.id, { counted: s.counted, notCounted: s.notCounted }]));
  return { team, rows, sum, fix, over, counts, needsFix: review.summary.reduce((a, s) => a + s.needsFix, 0), needsApproval: review.summary.reduce((a, s) => a + s.needsApproval, 0),
    awaiting: review.summary.reduce((a, s) => a + s.awaiting, 0), awaitingMinutes: review.summary.reduce((a, s) => a + s.awaitingMinutes, 0) };
}

/** The headline figures, for the whole company on the overview and for one team on its own page. */
function kpiTiles(ctx: Ctx, a: { recorded: number; target: number; expected: number; remaining: number; idleTotal: number; completed: number; needsFix: number; needsApproval: number; awaiting: number; awaitingMinutes: number }, r: { from: string; to: string }, qs: string): Safe {
  const { t } = ctx;
  const p1 = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
  return html`<div class="kpis">
    <div class="hero"><small>${t('recorded')}</small><b id="hero-recorded">${mins(ctx, a.recorded)}</b><small>${r.from === r.to ? r.from : `${r.from} → ${r.to}`}</small></div>
    <div id="kpi-till-now"><small>${t('tillNow')}</small><b>${pctText(p1(a.recorded, a.expected))}</b><small>${t('outOf')} ${mins(ctx, a.expected)}</small></div>
    <div id="kpi-of-target"><small>${t('ofTarget', { h: targetHours(ctx) })}</small><b>${pctText(p1(a.recorded, a.target))}</b><small>${t('outOf')} ${mins(ctx, a.target)}</small></div>
    <div id="kpi-remaining"><small>${t('remaining')}</small><b>${mins(ctx, a.remaining)}</b></div>
    <div id="kpi-idle" data-tip="${t('idleKey')}"><small>${t('idleCol')}</small><b>${mins(ctx, a.idleTotal)}</b><small>${t('idleKeyShort')}</small></div>
    <div id="kpi-over"><small>${t('overEstimate')}</small><b><a href="/review?${qs}&only=approval#issues">${a.needsApproval}</a></b>${a.needsApproval ? html`<span class="flag bad">⏱ ${t('needsApproval')}</span>` : html`<span class="flag ok">✓</span>`}</div>
    <div id="kpi-awaiting"><small>${t('awaitingDecision')}</small><b><a href="/review?${qs}&only=pending#issues">${a.awaiting}</a></b><small>${mins(ctx, a.awaitingMinutes)}</small></div>
    <div><small>${t('completed')}</small><b>${a.completed}</b></div>
    <div><small>${t('needsReview')}</small><b><a href="/review?${qs}">${a.needsFix}</a></b>${a.needsFix ? html`<span class="flag bad">✕ ${t('needsFix')}</span>` : html`<span class="flag ok">✓</span>`}</div>
  </div>`;
}

export async function overviewPage(ctx: Ctx): Promise<Reply> {
  const teams = TEAMS.filter((x) => ctx.visibleTeams.includes(x));
  if (!teams.length) throw new HttpError(403, 'forbidden');
  const r = rangeParams(ctx);
  const { t } = ctx;
  const data = await Promise.all(teams.map((team) => teamSummary(ctx, team, r)));
  const all = data.reduce((a, d) => ({ recorded: a.recorded + d.sum.recorded, target: a.target + d.sum.target, expected: a.expected + d.sum.expected, remaining: a.remaining + d.sum.remaining, idleTotal: a.idleTotal + d.sum.idleTotal, completed: a.completed + d.sum.completed, needsFix: a.needsFix + d.needsFix, needsApproval: a.needsApproval + d.needsApproval, awaiting: a.awaiting + d.awaiting, awaitingMinutes: a.awaitingMinutes + d.awaitingMinutes }),
    { recorded: 0, target: 0, expected: 0, remaining: 0, idleTotal: 0, completed: 0, needsFix: 0, needsApproval: 0, awaiting: 0, awaitingMinutes: 0 });
  const p1 = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
  const w = (n: number, d: number) => (d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0);
  // SVG attributes instead of inline styles: the page's CSP forbids style="".
  // worked time as a share of the target; the lighter part is what was expected by now and is not there yet
  const meter = (s: { recorded: number; target: number; expected: number }) => {
    const v = w(s.recorded, s.target); const e = Math.max(0, w(s.expected, s.target) - v);
    return html`<svg class="meter" viewBox="0 0 100 4" preserveAspectRatio="none" role="img" aria-label="${t('workedTime')} ${v}%"><rect class="bg" width="100" height="4"/><rect class="v" width="${v}" height="4"/><rect class="e" x="${v}" width="${e}" height="4"/></svg>`;
  };
  const qs = `from=${r.from}&to=${r.to}`;
  const axis = sharedAxis(data.flatMap((d) => d.rows.map((x) => x.days[0])));
  const attention = data.flatMap((d) => d.rows.map((x) => ({ team: d.team, x, fix: d.fix.get(x.person.id) ?? 0 })))
    .filter((a) => a.fix > 0 || (a.x.tasksCompleted > 0 && a.x.total.recorded === 0)).sort((a, b) => b.fix - a.fix);
  const body = html`<h1>${t('overview')}</h1>
  ${rangeFilter(ctx, '/overview', r)}
  ${coverageBanner(ctx)}
  <section id="overview" data-live-region>
  ${kpiTiles(ctx, all, r, qs)}
  <div class="legend2"><span class="lv">${t('workedTime')}</span><span class="ld">${t('noTimes')}</span><span class="li">${t('idle')}</span><span class="lk">${t('breakWord')}</span><span class="lkb">${t('breakBad')}</span><span class="ln">${t('noDataTime')}</span>${r.from === r.to ? html`<span class="lp">${t('inProgress')} · ${t('estimated')}</span><span class="lf">${t('inProgressFlag')}</span><span class="lh">${t('tlHint')}</span>` : ''}</div>
  <div class="legend2 chipkey"><span><b class="chip over">n</b> ${t('overKey', { pct: String(ctx.settings.schedule.estimateTolerancePct ?? 25) })}</span><span><b class="chip fix">n</b> ${t('fixKey')}</span></div>
  <div class="teamcards">${data.map((d) => html`<article class="card teamcard" data-team="${d.team}">
    <h2><a href="/team/${d.team}?${qs}">${t(d.team as 'data')}</a> <small>${d.rows.length} ${t('people2')}</small></h2>
    ${meter(d.sum)}
    <div class="figs">
      <div><small>${t('recorded')}</small><b>${mins(ctx, d.sum.recorded)}</b></div>
      <div><small>${t('tillNow')}</small><b>${pctText(p1(d.sum.recorded, d.sum.expected))}</b></div>
      <div><small>${t('worked')} / ${t('completed')}</small><b>${d.sum.worked} / ${d.sum.completed}</b></div>
      <div><small>${t('needsReview')}</small><b><a href="/review?${qs}&team=${d.team}">${d.needsFix}</a></b></div>
    </div>
    <table class="grid inner"><tbody>${d.rows.map((x) => { const over = d.over.get(x.person.id) ?? 0; const fix = d.fix.get(x.person.id) ?? 0; const link = `/review?${qs}&team=${d.team}&person=${x.person.id}`;
      // One block per person, everything inside the card: name and worked time, the bar, then the figures with two
      // fixed places at the end — over the estimate (red) and needs fixing (amber) — so they line up down the card.
      return html`<tr data-person="${x.person.id}"><td class="prow">
        <div class="phead"><span class="pwho"><a class="pname" href="/team/${d.team}/person/${x.person.id}?${qs}">${x.person.display_name}</a>${x.total.leaveDays ? html` <span class="chip leave">${t('onLeave')}${r.from === r.to ? '' : ` × ${x.total.leaveDays}`}</span>` : ''}</span>
          <span class="pwork"><b class="rec">${mins(ctx, x.total.recorded)}</b> <small data-tip="${t('worked')} / ${t('completed')}">${x.tasksWorked} / ${x.tasksCompleted}</small></span></div>
        ${r.from === r.to ? timeline(ctx, x.days[0], axis) : meter(x.total)}
        <div class="pfoot"><span class="pstats"><small>${t('tillNow')}: <b>${pctText(x.total.tillNowPct)}</b></small><small class="idlenow" data-idle-total="${x.total.idleTotal}">${t('idleCol')}: <b>${mins(ctx, x.total.idleTotal)}</b></small></span>
          <span class="pflags">${over > 0 ? html`<a class="chip over" href="${link}&only=approval#issues" data-tip="${t('overTip', { n: String(over), pct: String(ctx.settings.schedule.estimateTolerancePct ?? 25) })}">${over}</a>` : html`<span class="chip over zero" data-tip="${t('overNone')}">0</span>`}${fix > 0
            ? html`<a class="chip fix" href="${link}&only=fix#issues" data-tip="${t('fixTip', { n: String(fix) })}">${fix}</a>` : html`<span class="chip fix zero" data-tip="${t('fixNone')}">0</span>`}</span></div>
      </td></tr>`; })}</tbody></table>
  </article>`)}</div>
  ${attention.length ? html`<h2>${t('needsReview')}</h2><table class="grid"><thead><tr><th>${t('person')}</th><th>${t('team')}</th><th>${t('needsFix')}</th><th>${t('completed')}</th><th>${t('recorded')}</th></tr></thead><tbody>
    ${attention.map((a) => html`<tr><td data-label="${t('person')}"><a href="/review?${qs}&team=${a.team}&person=${a.x.person.id}">${a.x.person.display_name}</a></td><td data-label="${t('team')}">${t(a.team as 'data')}</td>
      <td data-label="${t('needsFix')}" class="${a.fix ? 'bad' : ''}">${a.fix}</td><td data-label="${t('completed')}">${a.x.tasksCompleted}</td><td data-label="${t('recorded')}">${mins(ctx, a.x.total.recorded)}</td></tr>`)}</tbody></table>` : ''}
  </section>`;
  return { body: layout(ctx, t('overview'), body) };
}

function fieldDisplay(task: { custom_fields: { gid: string; display_value?: string | null; text_value?: string | null; enum_value?: { name?: string } | null }[] }, gid: string): string | null {
  const f = task.custom_fields.find((x) => x.gid === gid);
  return f ? (f.text_value ?? f.enum_value?.name ?? f.display_value ?? null) : null;
}

/** Minutes of the day as a clock time, e.g. 603 -> 10:03. */
export const clock = (m: number) => formatClock(m);
/** The day's target in hours, for labels such as "of 8 h". */
const targetHours = (ctx: Ctx) => String(Math.round(((ctx.settings.schedule.targetMinutes ?? 480) / 60) * 10) / 10);
/** Recorded time against a reference (expected by now, or the whole target): the share and the reference itself. */
const share = (ctx: Ctx, p: number | null, of: number) => html`<b>${pctText(p)}</b><br><small>${ctx.t('outOf')} ${mins(ctx, of)}</small>`;
/** Clock spans as "10:03–10:20, 10:30–11:00", each kept left-to-right inside Arabic text. */
export const clockSpans = (list: (readonly [number, number])[]): Safe[] => list.map(([a, b], i) => html`${i ? '، ' : ''}<bdi dir="ltr">${clock(a)}–${clock(b)}</bdi>`);

/** The from–to ranges read from the owner's comments for a record, with their sum against the Total time. */
function commentLine(ctx: Ctx, r: RecordRow): Safe | '' {
  const ranges = r.details.commentRanges as [number, number][] | undefined;
  const sum = r.details.commentMinutes as number | undefined;
  if (!Array.isArray(ranges) || typeof sum !== 'number') return '';
  const diff = r.details.commentDiff as number | undefined;
  const { t } = ctx;
  const pauses = r.details.commentMode === 'pauses' ? (r.details.commentPauses as [number, number][] | undefined) ?? [] : null;
  const verdict = r.details.derivedFromComment ? html`<span class="ok">${t('usedAsTotal')}</span>`
    : typeof diff !== 'number' ? '' : Math.abs(diff) < Math.max(1, ctx.settings.discrepancyWarnMinutes) ? html`<span class="ok">✓ ${t('matchesTotal')}${diff ? ` (${diff > 0 ? '+' : ''}${diff})` : ''}</span>`
      : html`<span class="warnc">⚠ ${t('differsFromTotal')} ${diff > 0 ? '+' : ''}${diff} ${t('minutes')}</span>`;
  return html`<br><small class="cranges" data-comment-minutes="${sum}" data-comment-mode="${pauses ? 'pauses' : 'ranges'}">${pauses ? html`${t('commentPauses')} (${clockSpans(pauses)})` : html`${t('commentRanges')}: ${clockSpans(ranges)}`} = ${sum} ${t('minutes')} ${verdict}</small>`;
}

export interface CommentRow { gid: string; task_gid?: string; created_by_gid: string | null; created_by_name: string | null; created_at: Date; text: string }
export const loadComments = (source: string, taskGids: string[]) => (taskGids.length ? q<CommentRow>(
  'select gid, task_gid, created_by_gid, created_by_name, created_at, text from task_comments where source = $1 and task_gid = any($2) order by created_at', [source, taskGids]) : Promise.resolve([] as CommentRow[]));

/** A task's comments exactly as written, each with what was read from it (work spans, pauses, stop/back notes). */
export function commentsList(ctx: Ctx, comments: CommentRow[], names: Map<string, string>, id?: string): Safe {
  const { t } = ctx;
  const pairs = (l: { start: number; end: number }[]) => clockSpans(l.map((x) => [x.start, x.end] as const));
  return html`<ul class="comments"${id ? html` id="${id}"` : ''}>${comments.map((c) => { const log = parseWorkLog(c.text); return html`<li data-comment="${c.gid}">
    <small>${(c.created_by_gid && names.get(c.created_by_gid)) || c.created_by_name || '—'} · ${dt(ctx, c.created_at)}</small><div class="notes" dir="auto">${c.text}</div>
    ${log.work.length ? html`<small class="ok">${t('readAsWork')}: ${pairs(log.work)} = ${rangesTotalMinutes(log.work)} ${t('minutes')}</small>` : ''}
    ${log.pauses.length ? html`<small class="warnc">${t('readAsPause')}: ${pairs(log.pauses)}</small>` : ''}
    ${log.maybe.length ? html`<small class="muted">${t('readAsMaybe')}: ${pairs(log.maybe)}</small>` : ''}
    ${log.events.length ? html`<small class="warnc">${log.events.map((e, i) => html`${i ? '، ' : ''}${e.type === 'stop' ? t('readAsStop') : t('readAsBack')} <bdi dir="ltr">${clock(e.at)}</bdi>`)}</small>` : ''}</li>`; })}</ul>`;
}

/** The task's estimate as typed and how the time taken compares with it. */
/**
 * The pencil on an entry that has a time, for those who decide for its team: count another time for it in this system
 * (typed like in Asana: "1h 30m", "90"), or take it out. Nothing is written to Asana. `undo` adds "undo" when there
 * already is a decision.
 */
export function pencil(ctx: Ctx, recordKey: string, opts: { reject?: boolean; undo?: boolean } = {}): Safe {
  const { t } = ctx; const back = ctx.url.pathname + ctx.url.search;
  const hidden = (decision: string) => html`${csrfField(ctx)}<input type="hidden" name="record_key" value="${recordKey}"><input type="hidden" name="back" value="${back}"><input type="hidden" name="decision" value="${decision}">`;
  return html`<details class="more-decide pencil"><summary data-tip="${t('pencilTip')}"><span aria-hidden="true">✎</span> ${t('pencil')}</summary><div class="decision">
    <form method="post" action="/api/approvals" class="inline decide adjust">${hidden('adjusted')}<input name="minutes" required maxlength="20" placeholder="${t('adjustPlaceholder')}" aria-label="${t('adjust')}"><input name="note" placeholder="${t('decisionNote')}" maxlength="200"><button class="btn small ghost">✎ ${t('adjust')}</button></form>
    ${opts.reject === false ? '' : html`<form method="post" action="/api/approvals" class="inline decide">${hidden('rejected')}<input name="note" placeholder="${t('decisionNote')}" maxlength="200"><button class="btn small danger">✕ ${t('reject')}</button></form>`}
    ${opts.undo ? html`<form method="post" action="/api/approvals" class="inline decide">${hidden('reset')}<button class="btn small ghost">${t('undoDecision')}</button></form>` : ''}</div></details>`;
}

function estimateCell(ctx: Ctx, r: RecordRow): { state: string; view: Safe } {
  const { t } = ctx;
  if (r.kind !== 'asana_custom') return { state: 'na', view: html`—` };
  const raw = (r.details.estimateRaw as string | null | undefined) ?? null;
  const est = typeof r.details.estimateMinutes === 'number' ? r.details.estimateMinutes : null;
  const v = estimateVerdict(r.countable ? r.duration_minutes : null, est, ctx.settings.schedule.estimateTolerancePct ?? 25, ctx.settings.schedule.estimateGraceMinutes ?? 5);
  const shown = html`<code>${raw === null ? '∅' : raw}</code>${est !== null ? html` <small>= ${mins(ctx, est)}</small>` : ''}`;
  const verdict = v.state === 'no_estimate' ? html`<span class="bad">✕ ${raw && raw.trim() ? t('estimateUnreadable') : t('estimateMissing')}</span>`
    : v.state === 'over' ? html`<span class="bad"><b>⏱ +${v.overPct}%</b> — ${t('needsApproval')}</span>`
      : v.state === 'slightly_over' ? html`<span class="ok">✓ +${v.overPct}% ${t('withinAllowance')}</span>`
        : v.state === 'within' ? html`<span class="ok">✓ ${t('withinEstimate')}</span>` : '';
  return { state: v.state, view: html`${shown}${verdict ? html`<br><small>${verdict}</small>` : ''}` };
}

export function recordsTable(ctx: Ctx, records: RecordRow[], names: Map<string, string>, mayDecide = false): Safe {
  const { t } = ctx;
  // an entry with a readable time (counted, adjusted or rejected) can be adjusted by those who decide for the team
  const adjustable = (r: RecordRow) => mayDecide && r.kind === 'asana_custom' && r.parse_status === 'ok' && Number(r.details.originalMinutes ?? r.duration_minutes ?? 0) > 0;
  if (!records.length) return html`<p class="muted">${t('noData')}</p>`;
  return html`<table class="grid records"><thead><tr><th>${t('source')}</th><th>${t('rawTotal')}</th><th>${t('parsed')}</th><th>${t('f_estimated_time')}</th><th>${t('rawStart')}</th><th>${t('rawEnd')}</th>
    <th>${t('interval')}</th><th>${t('discrepancy')}</th><th>${t('date')}</th><th>${t('enteredBy')}</th><th>${t('owner')}</th><th>${t('counted')}</th></tr></thead><tbody>
    ${records.map((r) => html`<tr class="${r.countable ? '' : 'nc'}" data-record="${r.record_key}">
      <td data-label="${t('source')}">${r.kind === 'asana_native' ? 'Asana time entry' : 'Total time'}${r.field_gid ? html`<br><small>field ${r.field_gid}</small>` : ''}</td>
      <td data-label="${t('rawTotal')}"><code class="raw">${r.raw_total === null ? '∅ (blank)' : JSON.stringify(r.raw_total)}</code></td>
      <td data-label="${t('parsed')}" class="parsed">${r.duration_minutes === null ? `— (${r.parse_status})` : `${r.duration_minutes} ${t('minutes')} = ${mins(ctx, r.duration_minutes)}`}</td>
      <td data-label="${t('f_estimated_time')}" data-estimate="${estimateCell(ctx, r).state}">${estimateCell(ctx, r).view}</td>
      <td data-label="${t('rawStart')}"><code>${r.raw_start ?? '∅'}</code></td>
      <td data-label="${t('rawEnd')}"><code>${r.raw_end ?? '∅'}</code></td>
      <td data-label="${t('interval')}">${r.interval_minutes === null ? '—' : `${r.interval_minutes} ${t('minutes')}`}${commentLine(ctx, r)}</td>
      <td data-label="${t('discrepancy')}" class="${r.discrepancy_minutes !== null && r.discrepancy_minutes <= -Math.max(1, ctx.settings.discrepancyWarnMinutes) && !(typeof r.details.commentDiff === 'number' && Math.abs(r.details.commentDiff) < Math.max(1, ctx.settings.discrepancyWarnMinutes)) ? 'warn' : 'muted'}">${r.discrepancy_minutes === null ? '—' : `${r.discrepancy_minutes > 0 ? '+' : ''}${r.discrepancy_minutes} ${t('minutes')}`}</td>
      <td data-label="${t('date')}">${r.work_date ?? '—'} <small>${r.date_source ?? ''}</small></td>
      <td data-label="${t('enteredBy')}">${(r.details.enteredByName as string | null | undefined) ?? (r.kind === 'asana_native' && r.person_gid ? names.get(r.person_gid) ?? r.person_gid : '—')}${r.details.correctedBy ? html`<br><small class="warnc">${t('correctedBy')}: ${r.details.correctedBy as string}</small>` : ''}</td>
      <td data-label="${t('owner')}">${r.owner_gid ? names.get(r.owner_gid) ?? r.owner_gid : '—'}</td>
      <td data-label="${t('counted')}">${r.countable ? html`<span class="ok">✓ ${t('counted')}${r.person_gid ? ` · ${names.get(r.person_gid) ?? r.person_gid}` : ''}</span>` : html`<span class="bad">✗ ${t('notCounted')}</span>`}
${((a) => (a?.decision === 'approved' ? html`<br><small class="ok">${t('approvedBy')} ${a.by}</small>` : a?.decision === 'rejected' ? html`<br><small class="bad">${t('rejectedBy')} ${a.by}${a.note ? `: ${a.note}` : ''}</small>`
  : a?.decision === 'adjusted' ? html`<br><small class="ok">${t('adjustedBy')} ${a.by}: ${mins(ctx, a.minutes)} ${t('insteadOf')} ${mins(ctx, r.details.originalMinutes as number)}${a.note ? ` — ${a.note}` : ''}</small>` : ''))(r.details.approval as { decision?: string; by?: string; note?: string | null; minutes?: number } | undefined)}
        <br><small class="reason" data-reason="${r.reason_code}">${ctx.lang === 'ar' ? REASON_AR[r.reason_code] ?? r.reason_detail : r.reason_detail}</small>
        ${adjustable(r) ? pencil(ctx, r.record_key, { reject: (r.details.approval as { decision?: string } | undefined)?.decision !== 'rejected', undo: !!r.details.approval }) : ''}</td>
    </tr>`)}</tbody></table>`;
}

const isSelfPage = (p: { person_id: number | null }, person: { id: number }) => p.person_id === person.id;

export async function personPage(ctx: Ctx, team: string, personId: number): Promise<Reply> {
  if (!(TEAMS as readonly string[]).includes(team)) throw new HttpError(404, 'unknown team');
  const p = ctx.principal as NonNullable<Ctx['principal']>;
  const person = (await listPeople(team)).find((x) => x.id === personId);
  // a team member may open their own page; anyone else needs access to the team
  if (!(p.person_id === personId && person) && !canViewTeam(p, team)) throw new HttpError(403, 'forbidden');
  if (!person) throw new HttpError(404, 'not found');
  const today = todayLocal(ctx);
  let from = dateParam(ctx, 'from', dateParam(ctx, 'date', today));
  let to = dateParam(ctx, 'to', from);
  if (to < from) [from, to] = [to, from];
  if (daysBetween(from, to).length > 62) to = addDays(from, 61);
  const tz = ctx.settings.schedule.timezone;
  const { data, tasks, allRecords } = await personTasks(ctx.source, person, from, to, p, tz);
  const names = await asanaUserNames(ctx.source);
  const comments = await loadComments(ctx.source, tasks.map((x) => x.gid));
  const { t } = ctx;
  // Editing in Asana: only on your own page, only when an admin has switched it on, and (with live data) only once
  // your own Asana account is connected, so the change is made as you.
  const writesOn = isSelfPage(p, person) && ctx.settings.asanaWritesEnabled;
  const connection = writesOn && ctx.source === 'live' ? await userConnection(p.id) : null;
  const mayEdit = writesOn && (ctx.source === 'demo' || !!connection);
  const projectsForEdit = mayEdit ? await loadProjectConfigs() : null;
  const editApi = mayEdit ? await apiForUser(ctx.source, p.id) : null;
  const optionCache = new Map<string, EnumOption[]>();
  const optionsFor = async (gid: string) => { if (!optionCache.has(gid)) optionCache.set(gid, await enumOptions(editApi, ctx.source, gid)); return optionCache.get(gid) as EnumOption[]; };
  const editForms = new Map<string, Safe>();
  if (mayEdit && projectsForEdit) for (const task of tasks.filter((x) => x.assignee_gid === person.asana_user_gid)) {
    const fields = editableFields(task.custom_fields as AsanaCustomField[], task.effective_projects, projectsForEdit);
    if (!fields.length) continue;
    const inputs: Safe[] = [];
    for (const f of fields) {
      const label = t(`f_${f.key}` as 'f_status');
      const control = f.isEnum
        ? html`<select name="${f.key}">${(await optionsFor(f.gid)).some((o) => o.name === (f.raw ?? '')) || !f.raw ? '' : html`<option value="${f.raw}" selected>${f.raw}</option>`}${(await optionsFor(f.gid)).map((o) => html`<option value="${o.name}" ${o.name === (f.raw ?? '') ? 'selected' : ''}>${o.name}</option>`)}</select>`
        : html`<input name="${f.key}" value="${f.raw ?? ''}" dir="ltr" autocomplete="off">`;
      inputs.push(html`<label>${label} ${control}<input type="hidden" name="seen_${f.key}" value="${f.raw ?? ''}"></label>`);
    }
    editForms.set(task.gid, html`<details class="edit"${ctx.query.get('edit') && ctx.url.hash === `#task-${task.gid}` ? ' open' : ''}><summary>${t('editInAsana')}</summary>
      <form method="post" action="/api/tasks/${task.gid}/fields" class="grid-form editform">${csrfField(ctx)}<input type="hidden" name="key" value="${randomBytes(12).toString('hex')}"><input type="hidden" name="back" value="${ctx.url.pathname + ctx.url.search.replace(/[?&]edit=\w+/, '')}">
        ${inputs}<button>${t('saveToAsana')}</button><small>${t('editNote')}</small></form></details>`);
  }
  const editFlash = ctx.query.get('edit');
  const editBox = !isSelfPage(p, person) ? '' : html`${editFlash === 'ok' ? html`<p class="notice ok" id="edit-flash">✓ ${t('editOk')}</p>` : editFlash === 'nochange' ? html`<p class="notice" id="edit-flash">${t('editNochange')}</p>` : editFlash === 'connected' ? html`<p class="notice ok" id="edit-flash">✓ ${t('editConnected')}</p>` : ''}
    ${writesOn && ctx.source === 'live' ? (connection ? html`<p class="muted" id="asana-connection">${t('connectedAs')} <b>${connection.asana_user_name ?? '?'}</b> <form method="post" action="/auth/asana/disconnect-me" class="inline">${csrfField(ctx)}<button class="link">${t('disconnectAsana')}</button></form></p>`
      : html`<p class="notice" id="asana-connection">${t('connectFirst')} ${oauthConfigured() ? html`<a class="btn small" href="/auth/asana/connect">${t('connectAsana')}</a>` : ''}</p>`) : ''}`;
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
  <p class="muted">${t('presence')}: ${t('presenceNA')}</p>
  ${coverageBanner(ctx)}
  <form class="filters" method="get">
    <label>${t('from')} <input type="date" name="from" value="${from}"></label><label>${t('to')} <input type="date" name="to" value="${to}"></label>
    <button>${t('apply')}</button>
    ${canExportTeam(p, team) ? html`<a class="btn small" href="/export.csv?team=${team}&person=${person.id}&from=${from}&to=${to}">${t('exportCsv')}</a>` : ''}
  </form>
  ${editBox}${timerBox}${idleBox}
  <section id="person-${person.id}" data-live-region>
  <table class="grid"><thead><tr><th>${t('date')}</th><th>${t('dayLine')}</th><th>${t('workedTime')}</th><th>${t('tillNow')}</th><th>${t('ofTarget', { h: targetHours(ctx) })}</th><th>${t('remaining')}</th><th>${t('idleCol')}</th><th>${t('lastWork')}</th></tr></thead>
  <tbody>${days.map((m) => html`<tr><td data-label="${t('date')}">${m.date}<br>${leaveControl(ctx, person, m.date, m.onLeave)}</td><td data-label="${t('dayLine')}" class="tlcell">${timeline(ctx, m)}</td><td data-label="${t('workedTime')}" class="rec">${mins(ctx, m.recordedMinutes)}</td>
    <td data-label="${t('tillNow')}" class="num">${m.targetMinutes && m.dayState !== 'future' ? share(ctx, m.tillNowPct, m.expectedSoFarMinutes) : '—'}</td><td data-label="${t('ofTarget', { h: targetHours(ctx) })}" class="num">${m.targetMinutes ? pctText(m.ofTargetPct) : '—'}</td>
    <td data-label="${t('remaining')}" class="num">${m.targetMinutes ? mins(ctx, m.remainingMinutes) : '—'}${m.idleMinutes ? html`<br><small>${t('idle')}: ${mins(ctx, m.idleMinutes)}</small>` : ''}</td>
    <td data-label="${t('idleCol')}" class="num" data-idle-total="${m.idleTotalMinutes}">${idleCell(ctx, m)}</td>
    <td data-label="${t('lastWork')}">${m.lastVerifiedAt ? html`<b><bdi dir="ltr">${formatLocalTime(m.lastVerifiedAt, tz)}</bdi></b>` : '—'}${m.lastTask ? html`<small class="clip" dir="auto" data-tip="${m.lastTask}">${m.lastTask}</small>` : ''}</td></tr>`)}</tbody></table>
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
      ${recordsTable(ctx, recs, names, canApproveTeam(p, team))}
      ${editForms.get(task.gid) ?? ''}
      <details><summary>${t('description')}</summary><div class="notes" dir="auto">${task.notes?.trim() ? task.notes : '∅'}</div></details>
      ${((list) => (list.length ? html`<details${list.some((c) => { const l = parseWorkLog(c.text); return l.work.length + l.pauses.length + l.maybe.length + l.events.length > 0; }) ? ' open' : ''}><summary>${t('comments')} (${list.length})</summary>${commentsList(ctx, list, names)}</details>` : ''))(comments.filter((c) => c.task_gid === task.gid))}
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

