import { html, raw, type Safe } from './html.js';
import type { Ctx } from './context.js';
import { formatMinutes } from '../lib/duration.js';
import { formatLocalDateTime } from '../lib/time.js';
import { canRecordFor } from '../services/auth.js';

export const TEAMS = ['marketing', 'technical', 'data'] as const;

export function csrfField(ctx: Ctx): Safe {
  return html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`;
}

export const mins = (ctx: Ctx, m: number | null | undefined) => formatMinutes(m, ctx.lang);
export const pctText = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);
export const dt = (ctx: Ctx, d: Date | number | null | undefined) => formatLocalDateTime(d === null || d === undefined ? null : typeof d === 'number' ? d : d.getTime(), ctx.settings.schedule.timezone);

export type SyncView = 'fetching' | 'processing' | 'error' | 'stalled' | 'complete' | 'never';
/** One honest state for the header: importing, processing, done, or an error that needs someone. */
export function syncView(ctx: Ctx): SyncView {
  const { progress, lastSync, workerHeartbeat } = ctx.status;
  const fresh = (iso: string | null | undefined, sec: number) => !!iso && ctx.nowMs - Date.parse(iso) < sec * 1000;
  if (progress?.state === 'error') return 'error';
  if (progress && (progress.state === 'fetching' || progress.state === 'processing')) return fresh(progress.updatedAt, 180) || fresh(workerHeartbeat, 60) ? progress.state as SyncView : 'stalled';
  if (!lastSync) return 'never';
  return 'complete';
}

export function syncStatus(ctx: Ctx): Safe {
  const { t } = ctx; const s = ctx.status; const v = syncView(ctx);
  const last = s.lastSync ? dt(ctx, Date.parse(s.lastSync)) : t('never');
  const workerOk = !!s.workerHeartbeat && ctx.nowMs - Date.parse(s.workerHeartbeat) < 90000;
  const phase = s.progress?.phase === 'recent' ? t('phaseRecent') : s.progress?.phase === 'open' ? t('phaseOpen') : s.progress?.phase === 'backfill' ? t('phaseBackfill') : '';
  const live = v === 'fetching' || v === 'processing'
    ? html`<span class="warnc" id="sync-state" data-state="${v}">⟳ ${t(v === 'fetching' ? 'syncFetching' : 'syncProcessing')}${phase ? ` (${phase})` : ''} · ${s.progress?.tasksProcessed ?? 0} ${t('tasksSoFar')}</span> · `
    : v === 'error' ? html`<span class="bad" id="sync-state" data-state="error" title="${s.progress?.message ?? s.lastError ?? ''}">${t('syncError')}</span> · `
    : v === 'stalled' ? html`<span class="bad" id="sync-state" data-state="stalled">${t('syncStalled')}</span> · ` : html`<span id="sync-state" data-state="${v}" hidden></span>`;
  return html`<span id="sync-status" data-live-region>${live}${t('lastSync')}: <b>${last}</b> · worker
    <span class="${workerOk ? 'ok' : 'bad'}">${workerOk ? 'online' : 'offline'}</span></span>`;
}

/** Shown on data pages until a full import has finished, so partial numbers are never read as final. */
export function coverageBanner(ctx: Ctx): Safe {
  const { t } = ctx; const c = ctx.status.coverage; const v = syncView(ctx);
  if (ctx.source === 'demo' || (c?.backfillAt && v !== 'error' && v !== 'stalled')) return html`<div id="coverage" data-live-region></div>`;
  const item = (done: boolean, label: string) => html`<span class="pill ${done ? 'okp' : 'warnp'}">${done ? '✓' : '…'} ${label}: ${t(done ? 'doneMark' : 'pendingMark')}</span> `;
  return html`<div id="coverage" data-live-region><p class="notice"><b>${t(v === 'error' ? 'syncError' : v === 'stalled' ? 'syncStalled' : 'partialTitle')}.</b>
    ${!c && v === 'never' ? t('neverSynced') : html`${item(!!c?.recentAt, t('partialRecent'))}${item(!!c?.openAt, t('partialOpen'))}${item(!!c?.backfillAt, `${t('partialBackfill')}${c?.backfillDays ? ` (${c.backfillDays}d)` : ''}`)}`}
    ${v === 'error' ? html`<br><small>${ctx.status.progress?.message ?? ctx.status.lastError ?? ''}</small>` : ''}</p></div>`;
}

export function layout(ctx: Ctx, title: string, body: Safe): string {
  const { t, principal: p, lang } = ctx;
  const back = encodeURIComponent(ctx.url.pathname + ctx.url.search);
  const teams = p ? TEAMS.filter((x) => ctx.visibleTeams.includes(x)) : [];
  const nav = p ? html`<nav class="main" aria-label="main">
      ${teams.length || p.is_admin ? html`<a href="/overview" class="${ctx.url.pathname === '/overview' ? 'active' : ''}">${t('overview')}</a>` : ''}
      ${teams.map((x) => html`<a href="/team/${x}" class="${ctx.url.pathname.startsWith(`/team/${x}`) ? 'active' : ''}">${t(x)}</a>`)}
      ${ctx.myPage ? html`<a href="${ctx.myPage}" class="${ctx.url.pathname === ctx.myPage ? 'active' : ''}">${t('myPage')}</a>` : ''}
      ${teams.length || p.is_admin || (p.projectAccess?.size ?? 0) > 0 ? html`<a href="/review" class="${ctx.url.pathname === '/review' ? 'active' : ''}">${t('review')}</a>` : ''}
      ${teams.length ? html`<a href="/pm" class="${ctx.url.pathname === '/pm' ? 'active' : ''}">${t('pm')}</a>` : ''}
      ${p.is_admin || TEAMS.some((x) => canRecordFor(p, x)) ? html`<a href="/breaks" class="${ctx.url.pathname === '/breaks' ? 'active' : ''}">${t('breaks')}</a>` : ''}
      <details class="more"><summary>${t('more')}</summary><div class="menu">
        <a href="/projects">${t('projects')}</a><a href="/tasks">${t('tasks')}</a><a href="/weekly">${t('weekly')}</a>
        ${p.is_admin ? html`<a href="/settings">${t('settings')}</a>` : ''}
      </div></details>
    </nav>` : '';
  return html`<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${t('app')}</title><link rel="stylesheet" href="/static/app.css"><meta name="robots" content="noindex"></head>
<body data-lang="${lang}">
<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><pattern id="tl-hatch" width="26" height="16" patternUnits="userSpaceOnUse"><rect class="hb" width="26" height="16"/><rect class="hl" width="11" height="16"/></pattern></defs></svg>
<header class="top">
  <a class="brand" href="/" aria-label="DigiTell Ops"><span class="wm"><span class="wd">digi</span><span class="wt">tell</span></span> Ops</a>
  <span class="badge ${ctx.source}">${ctx.source === 'demo' ? t('demo') : t('live')}</span>
  ${nav}
  <div class="tools">
    ${p ? html`<span class="conn"><span id="conn" class="dot" title="${t('reconnecting')}"></span><span id="conn-label" data-ok="${t('connected')}" data-bad="${t('reconnecting')}">${t('reconnecting')}</span></span> ${syncStatus(ctx)}` : ''}
    <a class="lang" href="/lang/${lang === 'ar' ? 'en' : 'ar'}?back=${back}">${lang === 'ar' ? 'English' : 'عربي'}</a>
    ${p ? html`<a class="lang" href="/account/password">${t('changePassword')}</a>` : ''}
    ${p ? html`<form method="post" action="/logout" class="inline">${csrfField(ctx)}<button class="link">${t('logout')} (${p.name})</button></form>` : ''}
  </div>
</header>
<main id="main">${body}</main>
<footer><span id="latency" data-label="${t('liveLatency')}"></span> · ${t('readOnlyAsana')} · ${t('assistantOff')}</footer>
${p ? raw('<script src="/static/app.js" defer></script>') : ''}
</body></html>`.s;
}

export function selectOpts(options: [string, string][], selected: string | null | undefined): Safe {
  return html`${options.map(([v, label]) => html`<option value="${v}" ${v === (selected ?? '') ? raw('selected') : ''}>${label}</option>`)}`;
}
