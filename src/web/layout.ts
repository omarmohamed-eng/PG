import { html, raw, type Safe } from './html.js';
import type { Ctx } from './context.js';
import { formatMinutes } from '../lib/duration.js';
import { formatLocalDateTime } from '../lib/time.js';

export const TEAMS = ['marketing', 'technical', 'data'] as const;

export function csrfField(ctx: Ctx): Safe {
  return html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`;
}

export const mins = (ctx: Ctx, m: number | null | undefined) => formatMinutes(m, ctx.lang);
export const pctText = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);
export const dt = (ctx: Ctx, d: Date | number | null | undefined) => formatLocalDateTime(d === null || d === undefined ? null : typeof d === 'number' ? d : d.getTime(), ctx.settings.schedule.timezone);

export function syncStatus(ctx: Ctx): Safe {
  const s = ctx.status;
  const last = s.lastSync ? dt(ctx, Date.parse(s.lastSync)) : ctx.t('never');
  const workerAge = s.workerHeartbeat ? Math.round((Date.now() - Date.parse(s.workerHeartbeat)) / 1000) : null;
  const workerOk = workerAge !== null && workerAge < 90;
  return html`<span id="sync-status" data-live-region>${ctx.t('lastSync')}: <b>${last}</b> · worker
    <span class="${workerOk ? 'ok' : 'bad'}">${workerOk ? 'online' : 'offline'}</span>${s.lastError ? html` · <span class="bad" title="${s.lastError}">sync error</span>` : ''}</span>`;
}

export function layout(ctx: Ctx, title: string, body: Safe): string {
  const { t, principal: p, lang } = ctx;
  const back = encodeURIComponent(ctx.url.pathname + ctx.url.search);
  const teams = p ? TEAMS.filter((x) => ctx.visibleTeams.includes(x)) : [];
  const nav = p ? html`<nav class="main" aria-label="main">
      ${teams.map((x) => html`<a href="/team/${x}" class="${ctx.url.pathname.startsWith(`/team/${x}`) ? 'active' : ''}">${t(x)}</a>`)}
      <a href="/review" class="${ctx.url.pathname === '/review' ? 'active' : ''}">${t('review')}</a>
      <details class="more"><summary>${t('more')}</summary><div class="menu">
        <a href="/projects">${t('projects')}</a><a href="/tasks">${t('tasks')}</a><a href="/journeys">${t('journeys')}</a><a href="/weekly">${t('weekly')}</a>
        ${p.is_admin ? html`<a href="/settings">${t('settings')}</a>` : ''}
      </div></details>
    </nav>` : '';
  return html`<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${t('app')}</title><link rel="stylesheet" href="/static/app.css"><meta name="robots" content="noindex"></head>
<body data-lang="${lang}">
<header class="top">
  <a class="brand" href="/">DigiTell Ops</a>
  <span class="badge ${ctx.source}">${ctx.source === 'demo' ? t('demo') : t('live')}</span>
  ${nav}
  <div class="tools">
    ${p ? html`<span class="conn"><span id="conn" class="dot" title="${t('reconnecting')}"></span><span id="conn-label" data-ok="${t('connected')}" data-bad="${t('reconnecting')}">${t('reconnecting')}</span></span> ${syncStatus(ctx)}` : ''}
    <a class="lang" href="/lang/${lang === 'ar' ? 'en' : 'ar'}?back=${back}">${lang === 'ar' ? 'English' : 'عربي'}</a>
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
