import { html, type Safe } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { dt, layout, mins, TEAMS } from './layout.js';
import { canViewTeam } from '../services/auth.js';
import { reviewQueue, type ReviewItem } from '../services/review-queue.js';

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
  const body = html`<h1>${t('pm')}</h1>
    <p class="muted">${t('pmIntro')}</p>
    <section id="pm" data-live-region>${tiles}${teams.map(block)}</section>`;
  return { body: layout(ctx, t('pm'), body) };
}
