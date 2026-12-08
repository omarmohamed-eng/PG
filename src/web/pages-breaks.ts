import { html, type Safe } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, layout, mins, selectOpts, TEAMS } from './layout.js';
import { canRecordFor } from '../services/auth.js';
import { listPeople, scheduleFor } from '../services/team.js';
import { breakRules } from '../lib/schedule.js';
import { breakHabit, judgeBreaks, listBreaks, MAX_BREAK_MINUTES, type BreakFlag, type BreakRow } from '../services/breaks.js';
import { addDays, formatClock, formatLocalTime, isDateString, localDateOf, parseHHMM, zonedToUtc } from '../lib/time.js';

/**
 * Breaks: who took one, from when to when. Recorded here by an admin, a team's lead or a team editor; shown in purple
 * on the day's timeline; and summarised per person — how many, how long, at what time of day, and whether it repeats.
 */
export async function breaksPage(ctx: Ctx): Promise<Reply> {
  const p = ctx.principal as NonNullable<Ctx['principal']>; const { t } = ctx;
  const teams = TEAMS.filter((x) => canRecordFor(p, x));
  if (!p.is_admin && !teams.length) throw new HttpError(403, 'forbidden');
  const tz = ctx.settings.schedule.timezone;
  const today = localDateOf(ctx.nowMs, tz);
  const get = (k: string, fallback: string) => { const v = ctx.query.get(k); return isDateString(v) ? v : fallback; };
  let to = get('to', today); let from = get('from', addDays(to, -13));
  if (to < from) [from, to] = [to, from];
  if (from < addDays(to, -92)) from = addDays(to, -92);
  const people = (await listPeople()).filter((x) => canRecordFor(p, x.team_slug));
  const name = new Map(people.map((x) => [x.id, x.display_name]));
  const rows = await listBreaks(ctx.source, people.map((x) => x.id), from, to, tz);
  const back = ctx.url.pathname + ctx.url.search;
  const picked = ctx.query.get('person') ?? ''; const pickedDate = get('date', today);

  // the company's break rule (Settings → schedule); a person with their own shift keeps their own figures
  const rule = breakRules(ctx.settings.schedule);
  const clockOf = (min: number) => html`<bdi dir="ltr">${formatClock(min)}</bdi>`;
  const judged = new Map(people.map((person) => [person.id, { rules: breakRules(scheduleFor(ctx.settings.schedule, person)), ...judgeBreaks(rows.filter((r) => r.person_id === person.id), breakRules(scheduleFor(ctx.settings.schedule, person)), tz) }]));
  const flagChip = (f: BreakFlag, r: { allowance: number; notBefore: number; backBy: number }, dayTotal?: number): Safe => html`<span class="chip brkbad">⚠ ${f === 'early' ? html`${t('breakEarlyWord')} ${clockOf(r.notBefore)}` : f === 'late' ? html`${t('breakLateWord')} ${clockOf(r.backBy)}`
    : html`${t('breakOverTip', { a: mins(ctx, r.allowance), m: mins(ctx, dayTotal ?? 0) })}`}</span>`;
  const groups = [...teams.map((team) => [t(team as 'data'), people.filter((x) => x.team_slug === team)] as const), [t('noTeam'), people.filter((x) => !x.team_slug)] as const].filter(([, list]) => list.length);
  const form = html`<section class="card" id="add"><h2>${t('breakAdd')}</h2>
    <form method="post" action="/api/breaks" class="row">${csrfField(ctx)}<input type="hidden" name="back" value="${back}">
      <label>${t('person')} <select name="person_id" required><option value=""></option>${groups.map(([label, list]) => html`<optgroup label="${label}">${selectOpts(list.map((x) => [String(x.id), x.display_name]), picked)}</optgroup>`)}</select></label>
      <label>${t('date')} <input type="date" name="date" value="${pickedDate}" max="${today}" required></label>
      <label>${t('breakFrom')} <input type="time" name="start" required></label>
      <label>${t('breakTo')} <input type="time" name="end" required></label>
      <label>${t('note')} <input name="note" maxlength="200" placeholder="${t('breakNoteHint')}"></label>
      <button>${t('save')}</button></form>
    <p class="brkrule"><b>${t('breakRuleDay', { a: mins(ctx, rule.allowance) })}</b> · ${t('breakRuleNotBefore')} ${clockOf(rule.notBefore)} · ${t('breakRuleBackBy')} ${clockOf(rule.backBy)}</p>
    <p class="muted">${t('breakRule', { h: String(MAX_BREAK_MINUTES / 60) })}</p></section>`;

  // one strip per person over the same hours of the day: every break of the period laid on top of each other, so a
  // break taken at the same time day after day shows as a darker band
  const startOfDay = (r: BreakRow) => Math.round((r.started_at.getTime() - zonedToUtc(localDateOf(r.started_at.getTime(), tz), 0, tz)) / 60000);
  const axis0 = Math.min(parseHHMM(ctx.settings.schedule.shiftStart) ?? 540, ...rows.map((r) => Math.floor(startOfDay(r) / 60) * 60));
  const x = (m: number) => Math.max(0, Math.min(1000, Math.round(((m - axis0) / (1440 - axis0)) * 1000)));
  const span = (r: BreakRow) => `${formatLocalTime(r.started_at.getTime(), tz)}–${formatLocalTime(r.ended_at.getTime(), tz)}`;
  const len = (r: BreakRow) => Math.round((r.ended_at.getTime() - r.started_at.getTime()) / 60000);
  const strip = (list: BreakRow[]): Safe => html`<svg class="tl brkmap" viewBox="0 0 1000 16" preserveAspectRatio="none" role="img" aria-label="${t('breakWhen')}"><rect class="bg" width="1000" height="16"/>
    ${list.map((r) => html`<rect class="brk" x="${x(startOfDay(r))}" width="${Math.max(3, x(startOfDay(r) + len(r)) - x(startOfDay(r)))}" height="16" data-tip="${localDateOf(r.started_at.getTime(), tz)}\n${span(r)} · ${mins(ctx, len(r))}"/>`)}</svg>
    <div class="tlticks"><span>${formatClock(axis0)}</span><span>${formatClock(0)}</span></div>`;

  const byPerson = people.map((person) => ({ person, list: rows.filter((r) => r.person_id === person.id) })).filter((g) => g.list.length)
    .map((g) => ({ ...g, habit: breakHabit(g.list, tz), j: judged.get(g.person.id) as NonNullable<ReturnType<typeof judged.get>> })).sort((a, b) => b.habit.minutes - a.habit.minutes);
  const summary = byPerson.length === 0 ? html`<p class="muted">${t('breakNone')}</p>` : html`<table class="grid breaks">
    <thead><tr><th>${t('person')}</th><th>${t('breakCount')}</th><th>${t('breakDays')}</th><th>${t('breakTotal')}</th><th>${t('breakAverage')}</th><th>${t('breakViolations')}</th><th>${t('breakUsual')}</th><th>${t('breakWhen')}</th></tr></thead>
    <tbody>${byPerson.map(({ person, list, habit: h, j }) => html`<tr data-break-person="${person.id}">
      <td data-label="${t('person')}">${person.team_slug ? html`<a class="pname" href="/team/${person.team_slug}/person/${person.id}?from=${from}&to=${to}">${person.display_name}</a>` : html`<b>${person.display_name}</b>`}</td>
      <td data-label="${t('breakCount')}" class="num" data-count="${h.count}"><b>${h.count}</b></td>
      <td data-label="${t('breakDays')}" class="num" data-days="${h.days}">${h.days}</td>
      <td data-label="${t('breakTotal')}" class="num"><b>${mins(ctx, h.minutes)}</b></td>
      <td data-label="${t('breakAverage')}" class="num">${mins(ctx, h.average)}<br><small>${t('breakLongest')}: ${mins(ctx, h.longest)}</small></td>
      <td data-label="${t('breakViolations')}" data-violations="${j.overDays + j.early + j.late}">${j.overDays + j.early + j.late === 0 ? html`<span class="ok">✓</span> <small>${t('breakOk')}</small>` : html`
        ${j.overDays ? html`<span class="chip brkbad">⚠ ${t('breakOverDays', { n: String(j.overDays), a: mins(ctx, j.rules.allowance), m: mins(ctx, j.overMinutes) })}</span> ` : ''}
        ${j.early ? html`<span class="chip brkbad">⚠ ${t('breakEarlyWord')} ${clockOf(j.rules.notBefore)} × ${j.early}</span> ` : ''}
        ${j.late ? html`<span class="chip brkbad">⚠ ${t('breakLateWord')} ${clockOf(j.rules.backBy)} × ${j.late}</span>` : ''}`}</td>
      <td data-label="${t('breakUsual')}" data-repeats="${h.repeats ? '1' : '0'}">${h.repeats && h.usualStart !== null
        ? html`<span class="chip brk">${t('breakRepeats')}</span> <bdi dir="ltr">${formatClock(h.usualStart)}</bdi><br><small>${t('breakRepeatsOn', { n: String(h.usualDays), of: String(h.days) })}</small>`
        : html`<small>${t('breakNoPattern')}</small>`}</td>
      <td data-label="${t('breakWhen')}" class="tlcell">${strip(list)}</td>
    </tr>`)}</tbody></table>`;

  const list = rows.length === 0 ? '' : html`<h2>${t('breakList')}</h2><table class="grid">
    <thead><tr><th>${t('date')}</th><th>${t('person')}</th><th>${t('breakTime')}</th><th>${t('breakLength')}</th><th>${t('note')}</th><th>${t('recordedBy')}</th><th></th></tr></thead>
    <tbody>${[...rows].reverse().map((r) => { const j = judged.get(r.person_id); const fl = j?.flags.get(r.id) ?? []; return html`<tr data-break="${r.id}" data-flags="${fl.join(',')}">
      <td data-label="${t('date')}" class="nw">${localDateOf(r.started_at.getTime(), tz)}</td>
      <td data-label="${t('person')}">${name.get(r.person_id) ?? ''}</td>
      <td data-label="${t('breakTime')}" class="nw"><bdi dir="ltr">${span(r)}</bdi></td>
      <td data-label="${t('breakLength')}" class="num">${mins(ctx, len(r))}</td>
      <td data-label="${t('note')}">${j ? fl.map((f) => html`${flagChip(f, j.rules, j.dayTotals.get(localDateOf(r.started_at.getTime(), tz)))} `) : ''}${r.note ?? ''}</td>
      <td data-label="${t('recordedBy')}"><small>${r.recorded_by_name}</small></td>
      <td><form method="post" action="/api/breaks/${r.id}/delete" class="inline">${csrfField(ctx)}<input type="hidden" name="back" value="${back}"><button class="link">${t('breakDelete')}</button></form></td>
    </tr>`; })}</tbody></table>`;

  const body = html`<h1>${t('breaks')}</h1>
    <p class="muted">${t('breakIntro')}</p>
    ${form}
    <form class="filters" method="get"><label>${t('from')} <input type="date" name="from" value="${from}"></label><label>${t('to')} <input type="date" name="to" value="${to}"></label><button>${t('apply')}</button></form>
    <section id="breaks" data-live-region>
    <h2>${t('breakSummary')}</h2>
    ${summary}
    ${list}
    </section>`;
  return { body: layout(ctx, t('breaks'), body) };
}
