import { html, type Safe } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { dt, layout, mins, TEAMS } from './layout.js';
import { canViewTeam } from '../services/auth.js';
import { reviewQueue, type ReviewItem } from '../services/review-queue.js';
import { reviewData } from '../services/review.js';
import { addDays, isDateString, localDateOf } from '../lib/time.js';

/**
 * Project management: how many tasks each team has waiting in the "For Review" section of its board in Asana, and
 * which ones. A team is shown only to those who may see that team.
 */
export async function pmPage(ctx: Ctx): Promise<Reply> {
  const p = ctx.principal as NonNullable<Ctx['principal']>; const { t } = ctx;
  const teams = TEAMS.filter((x) => canViewTeam(p, x));
  if (!teams.length) throw new HttpError(403, 'forbidden');
  const { items, asOf } = await reviewQueue(ctx.source, [...teams]);
  const of = (team: string) => items.filter((x) => x.team === team);
  // how long a finished task has been waiting, in days once it is more than a day
  const waiting = (x: ReviewItem): Safe => {
    if (!x.completed_at) return html`<small>${t('pmNotDone')}</small>`;
    const m = Math.max(0, Math.round((ctx.nowMs - x.completed_at.getTime()) / 60000));
    return m >= 1440 ? html`<b>${Math.floor(m / 1440)}</b> ${t('pmDays')}` : html`${mins(ctx, m)}`;
  };
  const oldest = (list: ReviewItem[]) => list.filter((x) => x.completed_at).sort((a, b) => (a.completed_at as Date).getTime() - (b.completed_at as Date).getTime())[0];
  const tiles = html`<div class="kpis">
    <div class="hero" data-review-total="${items.length}"><small>${t('pmTotal')}</small><b>${items.length}</b><small>${asOf ? html`${t('pmAsOf')} <bdi dir="ltr">${dt(ctx, Date.parse(asOf))}</bdi>` : t('pmNever')}</small></div>
    ${teams.map((team) => { const list = of(team); const o = oldest(list); return html`<div data-review-team="${team}" data-count="${list.length}"><small>${t(team as 'data')}</small><b><a href="#pm-${team}">${list.length}</a></b>
      ${o ? html`<small>${t('pmOldest')}: ${waiting(o)}</small>` : html`<span class="flag ok">✓ ${t('pmNone')}</span>`}</div>`; })}
  </div>`;
  const block = (team: string): Safe => {
    const list = of(team);
    const people = [...list.reduce((m, x) => m.set(x.assignee_name ?? t('pmNoOwner'), (m.get(x.assignee_name ?? t('pmNoOwner')) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
    return html`<section id="pm-${team}"><h2>${t(team as 'data')} · ${list.length}</h2>
      ${list.length === 0 ? html`<p class="muted">${t('pmNone')}</p>` : html`
      <p class="pmwho">${people.map(([name, n]) => html`<span class="chip">${name} × ${n}</span> `)}</p>
      <table class="grid"><thead><tr><th>${t('task')}</th><th>${t('pmOwner')}</th><th>${t('pmBrand')}</th><th>${t('pmDoneAt')}</th><th>${t('pmWaiting')}</th></tr></thead>
      <tbody>${list.map((x) => html`<tr data-review-task="${x.task_gid}">
        <td data-label="${t('task')}">${x.local ? html`<a href="/tasks/${x.task_gid}">${x.task_name}</a>` : x.task_name}</td>
        <td data-label="${t('pmOwner')}">${x.person_id ? html`<a class="pname" href="/team/${team}/person/${x.person_id}">${x.assignee_name}</a>` : x.assignee_name ?? html`<small>${t('pmNoOwner')}</small>`}</td>
        <td data-label="${t('pmBrand')}">${x.brands.join('، ') || '—'}</td>
        <td data-label="${t('pmDoneAt')}" class="nw">${x.completed_at ? html`<bdi dir="ltr">${dt(ctx, x.completed_at)}</bdi>` : '—'}</td>
        <td data-label="${t('pmWaiting')}" class="nw">${waiting(x)}</td>
      </tr>`)}</tbody></table>`}</section>`;
  };
  // counted / not counted, per person, for a period (today unless another is chosen)
  const today = localDateOf(ctx.nowMs, ctx.settings.schedule.timezone);
  const get = (k: string, fallback: string) => { const v = ctx.query.get(k); return isDateString(v) ? v : fallback; };
  let from = get('from', today); let to = get('to', from);
  if (to < from) [from, to] = [to, from];
  if (from < addDays(to, -61)) from = addDays(to, -61);
  const reviews = await Promise.all(teams.map(async (team) => ({ team, summary: (await reviewData(ctx.source, p, ctx.settings.schedule, { from, to, team, nowMs: ctx.nowMs, warnMinutes: ctx.settings.discrepancyWarnMinutes })).summary })));
  const all = reviews.flatMap((x) => x.summary);
  const totalNot = all.reduce((a, s) => a + s.notCounted, 0); const totalCounted = all.reduce((a, s) => a + s.counted, 0);
  const counted = html`<section id="pm-counted"><h2>${t('pmCounted')}</h2><p class="muted">${t('pmCountedIntro')}</p>
    <form class="filters" method="get"><label>${t('from')} <input type="date" name="from" value="${from}"></label><label>${t('to')} <input type="date" name="to" value="${to}"></label><button>${t('apply')}</button></form>
    <div class="kpis"><div data-pm-counted="${totalCounted}"><small>${t('countedCol')}</small><b>${totalCounted}</b><small>${t('outOf')} ${totalCounted + totalNot}</small></div>
      <div data-pm-not-counted="${totalNot}"><small>${t('notCountedWord')}</small><b>${totalNot}</b>${totalNot ? html`<span class="flag bad">✕ ${t('needsFix')}</span>` : html`<span class="flag ok">✓</span>`}</div></div>
    <table class="grid"><thead><tr><th>${t('person')}</th><th>${t('team')}</th><th>${t('pmTasks')}</th><th>${t('countedCol')}</th><th>${t('notCountedWord')}</th></tr></thead>
    <tbody>${reviews.flatMap(({ team, summary }) => summary.map((s) => html`<tr data-pm-person="${s.person.id}" data-counted="${s.counted}" data-not-counted="${s.notCounted}">
      <td data-label="${t('person')}"><a class="pname" href="/team/${team}/person/${s.person.id}?from=${from}&to=${to}">${s.person.display_name}</a></td>
      <td data-label="${t('team')}">${t(team as 'data')}</td>
      <td data-label="${t('pmTasks')}" class="num">${s.counted + s.notCounted}</td>
      <td data-label="${t('countedCol')}" class="num">${s.counted + s.notCounted ? t('countedOf', { n: String(s.counted), of: String(s.counted + s.notCounted) }) : '—'}</td>
      <td data-label="${t('notCountedWord')}" class="num">${s.notCounted ? html`<a class="chip fix" href="/review?from=${from}&to=${to}&team=${team}&person=${s.person.id}&only=notcounted#issues" data-tip="${t('notCountedTip')}">${s.notCounted}</a>` : html`<span class="ok">✓</span>`}</td>
    </tr>`))}</tbody></table></section>`;
  const body = html`<h1>${t('pm')}</h1>
    <p class="muted">${t('pmIntro')}</p>
    <section id="pm" data-live-region>${tiles}${teams.map(block)}${counted}</section>`;
  return { body: layout(ctx, t('pm'), body) };
}
