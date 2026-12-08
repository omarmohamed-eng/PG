import { html } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, dt, layout, selectOpts, TEAMS } from './layout.js';
import { q, q1, notifyChange } from '../db.js';
import { setSetting, setSyncState, getSyncState } from '../services/settings.js';
import { createInvite, setGrant, upsertUser, type Role, passwordProblems, setPasswordByAdmin } from '../services/auth.js';
import { listPeople } from '../services/team.js';
import { validateSchedule, type Schedule } from '../lib/schedule.js';
import { isValidTimezone, parseHHMM } from '../lib/time.js';
import { oauthConfigured, oauthStatus, disconnectOAuth } from '../asana/oauth.js';
import { config } from '../config.js';
import { FIELD_KEYS } from '../asana/normalize.js';
import { reprocess } from '../asana/sync.js';

export function requireAdmin(ctx: Ctx) {
  if (!ctx.principal?.is_admin) throw new HttpError(403, 'forbidden');
}

const DAY_NAMES = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ar: ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'] };

export interface BulkResult { created: { name: string; email: string; link: string }[]; existing: string[]; skipped: string[] }
export async function settingsPage(ctx: Ctx, flash: { invite?: string; bulk?: BulkResult; created?: { name: string; email: string }; passwordSet?: string } = {}): Promise<Reply> {
  requireAdmin(ctx);
  const { t, settings } = ctx;
  const s = settings.schedule;
  const people = await listPeople(undefined, true);
  const users = await q<{ id: number; email: string; name: string; is_admin: boolean; person_id: number | null; active: boolean; has_password: boolean }>('select id, email, name, is_admin, person_id, active, password_hash is not null as has_password from users order by name');
  const grants = await q<{ id: number; user_id: number; scope_type: string; scope_id: string; role: string }>('select * from grants order by user_id, scope_type, scope_id');
  const projects = await q<{ gid: string; name: string }>('select gid, name from projects order by priority');
  const oauth = await oauthStatus();
  const webhooks = await q<{ id: number; resource_gid: string; asana_webhook_gid: string | null; has_secret: boolean; last_heartbeat_at: Date | null; last_event_at: Date | null }>(
    'select id, resource_gid, asana_webhook_gid, secret_enc is not null as has_secret, last_heartbeat_at, last_event_at from webhooks where source = $1 order by id', [ctx.source]);
  const delivery = await q1<{ n: number; p50: number | null; p95: number | null; pending: number; failed: number }>(`select count(*)::int as n,
      percentile_cont(0.5) within group (order by delivery_ms) as p50, percentile_cont(0.95) within group (order by delivery_ms) as p95,
      count(*) filter (where processed_at is null)::int as pending, count(*) filter (where processed_at is null and attempts >= 8)::int as failed
    from webhook_events where source = $1 and received_at > now() - interval '7 days'`, [ctx.source]);
  const lastSync = await getSyncState<Record<string, unknown>>(`last_success:${ctx.source}`);
  const personOpts: [string, string][] = [['', '—'], ...people.map((x) => [String(x.id), x.display_name] as [string, string])];
  const body = html`<h1>${t('settings')}</h1>
  ${flash.bulk ? html`<div class="card notice" id="bulk-result" data-skipped="${flash.bulk.skipped.length}">
    <b>${t('bulkCreated', { n: String(flash.bulk.created.length) })}</b> ${t('bulkLinksNote')}
    ${flash.bulk.created.length ? html`<table class="grid"><thead><tr><th>${t('name')}</th><th>${t('email')}</th><th>${t('setPasswordLink')}</th><th></th></tr></thead><tbody>
      ${flash.bulk.created.map((u) => html`<tr data-invite-for="${u.email}"><td>${u.name}</td><td>${u.email}</td><td><code class="copy">${u.link}</code></td>
        <td><a class="btn small" href="mailto:${u.email}?subject=${encodeURIComponent('DigiTell Ops')}&body=${encodeURIComponent(`${t('inviteMailBody')}\n${u.link}`)}">${t('sendByEmail')}</a></td></tr>`)}</tbody></table>` : ''}
    ${flash.bulk.existing.length ? html`<p><small>${t('bulkExisting')}: ${flash.bulk.existing.join(', ')}</small></p>` : ''}
    ${flash.bulk.skipped.length ? html`<p><small class="warnc">${t('bulkSkipped')}: ${flash.bulk.skipped.join(', ')}</small></p>` : ''}</div>` : ''}
  ${flash.created ? html`<div class="card notice" id="user-created">✓ ${t('userCreated', { name: flash.created.name, email: flash.created.email })}</div>` : ''}
  ${flash.passwordSet ? html`<div class="card notice" id="password-set">✓ ${t('passwordSetFor', { name: flash.passwordSet })}</div>` : ''}
  ${flash.invite ? html`<div class="card notice" id="invite-link"><b>Single-use set-password link (shown once, expires in 72h):</b><br><code class="copy">${flash.invite}</code></div>` : ''}

  <section class="card" id="settings-mode"><h2>${t('mode')}</h2>
    <form method="post" action="/settings/mode" class="row">${csrfField(ctx)}
      <select name="dataMode">${selectOpts([['demo', t('demo')], ['live', t('live')]], settings.dataMode)}</select><button>${t('save')}</button></form>
    <p class="muted">Demo and Live rows are stored separately (column <code>source</code>) and never mixed.</p></section>

  <section class="card" id="settings-schedule"><h2>${t('schedule')}</h2>
    <form method="post" action="/settings/schedule" class="grid-form">${csrfField(ctx)}
      <label>Timezone <input name="timezone" value="${s.timezone}" required></label>
      <fieldset><legend>Workdays</legend>${DAY_NAMES[ctx.lang].map((d, i) => html`<label><input type="checkbox" name="wd${i}" value="1" ${s.workdays.includes(i) ? 'checked' : ''}> ${d}</label>`)}</fieldset>
      <label>Shift start <input type="time" name="shiftStart" value="${s.shiftStart}" required></label>
      <label>Shift end <input type="time" name="shiftEnd" value="${s.shiftEnd}" required></label>
      <label>Daily target (hours) <input type="number" name="targetHours" min="1" max="16" step="0.5" value="${(s.targetMinutes ?? 480) / 60}"></label>
      <label>Allowed over the estimate (%) <input type="number" name="estimateTolerance" min="0" max="200" value="${s.estimateTolerancePct ?? 25}"></label>
      <label>…and never flag under (minutes over) <input type="number" name="estimateGrace" min="0" max="120" value="${s.estimateGraceMinutes ?? 5}"></label>
      <fieldset><legend>Break</legend>
        <label>Break per day (minutes, in as many parts as they like) <input type="number" name="breakAllowance" min="0" max="240" value="${s.breakAllowanceMinutes ?? 60}"></label>
        <label>No break before <input type="time" name="breakNotBefore" value="${s.breakNotBefore ?? '10:00'}"></label>
        <label>Back from the break by <input type="time" name="breakBackBy" value="${s.breakBackBy ?? '16:05'}"></label></fieldset>
      <label>Discrepancy warning (min) <input type="number" name="warn" min="0" value="${settings.discrepancyWarnMinutes}"></label>
      <button>${t('save')}</button></form></section>

  <section class="card" id="settings-asana"><h2>${t('asana')}</h2>
    <p>Workspace <code>1202318242154269</code> (digi-tell.co) · OAuth app: ${oauthConfigured() ? html`<span class="ok">configured</span>` : html`<span class="bad">ASANA_CLIENT_ID / ASANA_CLIENT_SECRET not set</span>`}
      · Callback URL to register in Asana: <code>${config.asanaRedirectUri}</code></p>
    <p>Live token: ${oauth ? html`<span class="ok">connected as ${oauth.asana_user_name ?? '?'}</span> (updated ${dt(ctx, oauth.updated_at)})` : process.env.ASANA_ACCESS_TOKEN ? html`<span class="ok">service token configured on the server</span>` : html`<span class="bad">not connected</span>`}
      ${ctx.status.lastError ? html`<br><span class="bad">Last error: ${ctx.status.lastError}</span>` : ''}</p>
    <form method="post" action="/settings/asana-writes" class="row" id="asana-writes">${csrfField(ctx)}<input type="hidden" name="enabled" value="${settings.asanaWritesEnabled ? '0' : '1'}">
      <span>${t('writesLabel')}: <b class="${settings.asanaWritesEnabled ? 'warnc' : 'ok'}">${settings.asanaWritesEnabled ? t('writesOn') : t('writesOff')}</b></span>
      <button class="btn small ${settings.asanaWritesEnabled ? 'ghost' : ''}">${settings.asanaWritesEnabled ? t('writesTurnOff') : t('writesTurnOn')}</button></form>
    <p class="muted">${t('writesHint')}</p>
    <div class="row">
      ${oauthConfigured() ? html`<a class="btn" href="/auth/asana/start">Connect Asana (read-only)</a>` : ''}
      ${oauth ? html`<form method="post" action="/settings/asana/disconnect" class="inline">${csrfField(ctx)}<button>Disconnect</button></form>` : ''}
      <form method="post" action="/settings/asana/sync" class="inline">${csrfField(ctx)}<button>Sync now (${ctx.source})</button></form>
      <form method="post" action="/settings/asana/verify" class="inline">${csrfField(ctx)}<button>Verify project fields</button></form>
      <form method="post" action="/settings/asana/webhooks" class="inline">${csrfField(ctx)}<button>Register webhooks</button></form>
      <form method="post" action="/settings/reprocess" class="inline">${csrfField(ctx)}<button>Reprocess records</button></form>
    </div>
    <p>Last sync: <code>${JSON.stringify(lastSync)}</code></p>
    <p>Webhook deliveries (7d): ${delivery?.n ?? 0} · p50 ${delivery?.p50 === null || delivery?.p50 === undefined ? '—' : `${Math.round(delivery.p50)} ms`} · p95 ${delivery?.p95 === null || delivery?.p95 === undefined ? '—' : `${Math.round(delivery.p95)} ms`} · pending ${delivery?.pending ?? 0} · failed ${delivery?.failed ?? 0}</p>
    <table class="grid"><thead><tr><th>Resource</th><th>Asana webhook</th><th>Handshake</th><th>Last heartbeat</th><th>Last event</th></tr></thead><tbody>
      ${webhooks.map((w) => html`<tr><td>${w.resource_gid}</td><td>${w.asana_webhook_gid ?? '—'}</td><td>${w.has_secret ? '✓' : '✗'}</td><td>${dt(ctx, w.last_heartbeat_at)}</td><td>${dt(ctx, w.last_event_at)}</td></tr>`)}</tbody></table>
    <p>${t('readOnlyAsana')} ${t('assistantOff')}</p></section>

  <section class="card" id="settings-owners"><h2>Journey owners</h2>
    <form method="post" action="/settings/owners" class="grid-form">${csrfField(ctx)}
      ${(['content', 'flow', 'design', 'execute'] as const).map((k) => html`<label>${k} <select name="${k}">${selectOpts(personOpts, settings.journeyOwners[k] ? String(settings.journeyOwners[k]) : '')}</select></label>`)}
      <button>${t('save')}</button></form></section>

  <section class="card" id="settings-roster"><h2>${t('people')}</h2>
    <table class="grid"><thead><tr><th>${t('name')}</th><th>${t('team')}</th><th>Asana user GID</th><th>${t('email')}</th><th>Shift override</th><th></th></tr></thead><tbody>
    ${people.map((x) => html`<tr><td colspan="6"><form method="post" action="/settings/people" class="row">${csrfField(ctx)}<input type="hidden" name="id" value="${x.id}">
      <input name="display_name" value="${x.display_name}" required><select name="team_slug"><option value="">—</option>${selectOpts(TEAMS.map((tm) => [tm, t(tm)]), x.team_slug)}</select>
      <input name="asana_user_gid" value="${x.asana_user_gid ?? ''}" pattern="\\d*" placeholder="GID"><input name="email" value="${x.email ?? ''}" placeholder="${t('email')}">
      <input name="shift_start" type="time" value="${x.shift?.shiftStart ?? ''}" title="start"><input name="shift_end" type="time" value="${x.shift?.shiftEnd ?? ''}" title="end">
      <label><input type="checkbox" name="active" value="1" ${x.active ? 'checked' : ''}> active</label>
      <label title="${t('seesAllHint')}"><input type="checkbox" name="sees_all" value="1" ${x.sees_all ? 'checked' : ''}> ${t('seesAll')}</label>
      <span class="leads" title="${t('leadsHint')}">${t('approvesFor')}: ${TEAMS.map((tm) => html`<label><input type="checkbox" name="approves_${tm}" value="1" ${(x.approves_teams ?? []).includes(tm) ? 'checked' : ''}> ${t(tm)}</label>`)}</span><button>${t('save')}</button></form></td></tr>`)}
    <tr><td colspan="6"><form method="post" action="/settings/people" class="row">${csrfField(ctx)}<input name="display_name" placeholder="+ ${t('name')}" required>
      <select name="team_slug">${selectOpts(TEAMS.map((tm) => [tm, t(tm)]), 'data')}</select><input name="asana_user_gid" pattern="\\d*" placeholder="Asana GID"><input name="email" placeholder="${t('email')}">
      <input type="hidden" name="active" value="1"><button>${t('save')}</button></form></td></tr></tbody></table></section>

  <section class="card" id="settings-users"><h2>${t('users')}</h2>
    <table class="grid"><thead><tr><th>${t('name')}</th><th>${t('email')}</th><th>Admin</th><th>${t('person')}</th><th>Grants</th><th></th></tr></thead><tbody>
    ${users.map((u) => html`<tr><td>${u.name}${u.has_password ? '' : html` <small class="warnc">(invite pending)</small>`}</td><td>${u.email}</td><td>${u.is_admin ? '✓' : ''}</td>
      <td>${people.find((x) => x.id === u.person_id)?.display_name ?? '—'}</td>
      <td>${grants.filter((g) => g.user_id === u.id).map((g) => html`<span class="pill">${g.scope_type}:${g.scope_type === 'project' ? projects.find((pr) => pr.gid === g.scope_id)?.name ?? g.scope_id : g.scope_id} = ${g.role}
        <form method="post" action="/settings/grants/${g.id}/delete" class="inline">${csrfField(ctx)}<button class="link" title="remove">✕</button></form></span> `)}
        <form method="post" action="/settings/grants" class="row">${csrfField(ctx)}<input type="hidden" name="user_id" value="${u.id}">
          <select name="scope">${selectOpts([...TEAMS.map((tm) => [`team:${tm}`, `team: ${t(tm)}`] as [string, string]), ...projects.map((pr) => [`project:${pr.gid}`, `project: ${pr.name}`] as [string, string])], '')}</select>
          <select name="role">${selectOpts([['viewer', 'Viewer'], ['editor', 'Editor'], ['admin', 'Admin']], 'viewer')}</select><button>+</button></form></td>
      <td><form method="post" action="/settings/invite" class="inline">${csrfField(ctx)}<input type="hidden" name="user_id" value="${u.id}"><button class="link">New set-password link</button></form>
        <form method="post" action="/settings/password" class="row setpw">${csrfField(ctx)}<input type="hidden" name="user_id" value="${u.id}"><input name="password" minlength="12" placeholder="${t('newPasswordFor')}" autocomplete="off" required><button class="btn small ghost">${t('setPassword2')}</button></form></td></tr>`)}
    </tbody></table>
    <h3>${t('addUserTitle')}</h3><p class="muted">${t('addUserHint')}</p>
    <form method="post" action="/settings/users" class="grid-form" id="add-user">${csrfField(ctx)}
      <label>${t('name')} <input name="name" required></label><label>${t('email')} <input type="email" name="email" required autocomplete="off"></label>
      <label>${t('firstPassword')} <input name="password" minlength="12" autocomplete="off" placeholder="${t('passwordRule')}"></label>
      <label>${t('person')} <select name="person_id">${selectOpts(personOpts, '')}</select></label>
      <label>${t('team')} <select name="team"><option value="">—</option>${selectOpts(TEAMS.map((tm) => [tm, t(tm)]), '')}</select></label>
      <label>Role <select name="role">${selectOpts([['viewer', 'Viewer'], ['editor', 'Editor']], 'viewer')}</select></label>
      <label><input type="checkbox" name="is_admin" value="1"> Admin</label><button>${t('addUser')}</button></form>
    <h3>${t('bulkTitle')}</h3><p class="muted">${t('bulkHint')}</p>
    <form method="post" action="/settings/users-bulk" class="grid-form">${csrfField(ctx)}<textarea name="emails" rows="6" placeholder="name.surname@company.com" required></textarea><button>${t('bulkButton')}</button></form></section>`;
  return { body: layout(ctx, t('settings'), body) };
}

const back = (to = '/settings'): Reply => ({ status: 303, headers: { Location: to } });

export async function settingsAction(ctx: Ctx, action: string, id?: number): Promise<Reply> {
  requireAdmin(ctx);
  const b = ctx.body;
  const me = (ctx.principal as NonNullable<Ctx['principal']>).id;
  const audit = (detail: Record<string, unknown>) => q('insert into audit_log (user_id, action, detail) values ($1, $2, $3)', [me, `settings:${action}`, JSON.stringify(detail)]);
  switch (action) {
    case 'mode': {
      const mode = b.dataMode === 'live' ? 'live' : 'demo';
      await setSetting('dataMode', mode); await audit({ mode }); await notifyChange('settings');
      return back();
    }
    case 'schedule': {
      const sched: Schedule = {
        timezone: (b.timezone ?? '').trim(), workdays: [0, 1, 2, 3, 4, 5, 6].filter((i) => b[`wd${i}`] === '1'),
        shiftStart: b.shiftStart ?? '', shiftEnd: b.shiftEnd ?? '', breaks: [], // no fixed break: unrecorded time is "no data"
        targetMinutes: Math.min(960, Math.max(60, Math.round((Number(b.targetHours) || 8) * 60))),
        estimateGraceMinutes: Math.min(120, Math.max(0, Math.round(b.estimateGrace === undefined || b.estimateGrace === '' ? 5 : Number(b.estimateGrace) || 0))),
        estimateTolerancePct: Math.min(200, Math.max(0, Math.round(b.estimateTolerance === undefined || b.estimateTolerance === '' ? 25 : Number(b.estimateTolerance) || 0))),
        // the break rule: an hour a day, not before 10:00 AM, back by 4:05 PM, unless set otherwise
        breakAllowanceMinutes: Math.min(240, Math.max(0, Math.round(b.breakAllowance === undefined || b.breakAllowance === '' ? 60 : Number(b.breakAllowance) || 0))),
        breakNotBefore: parseHHMM(b.breakNotBefore ?? '') === null ? '10:00' : (b.breakNotBefore as string).trim(),
        breakBackBy: parseHHMM(b.breakBackBy ?? '') === null ? '16:05' : (b.breakBackBy as string).trim(),
      };
      const errors = validateSchedule(sched);
      if (!isValidTimezone(sched.timezone)) errors.push('unknown timezone');
      if (errors.length) throw new HttpError(400, errors.join('; '));
      await setSetting('schedule', sched);
      await setSetting('discrepancyWarnMinutes', Math.max(0, Number(b.warn) || 0));
      await audit({ sched });
      await reprocess(ctx.source, null); // dates depend on timezone
      await notifyChange('settings');
      return back();
    }
    case 'owners': {
      const n = (v?: string) => (v ? Number(v) || null : null);
      await setSetting('journeyOwners', { content: n(b.content), flow: n(b.flow), design: n(b.design), execute: n(b.execute) });
      return back();
    }
    case 'people': {
      const shift = parseHHMM(b.shift_start ?? '') !== null && parseHHMM(b.shift_end ?? '') !== null ? { shiftStart: b.shift_start, shiftEnd: b.shift_end } : null;
      if (shift && validateSchedule({ ...ctx.settings.schedule, ...shift } as Schedule).length) throw new HttpError(400, 'invalid shift override');
      const team = TEAMS.includes(b.team_slug as (typeof TEAMS)[number]) ? b.team_slug : null;
      const gid = (b.asana_user_gid ?? '').trim() || null;
      if (gid && !/^\d+$/.test(gid)) throw new HttpError(400, 'Asana GID must be digits');
      const approves = TEAMS.filter((tm) => b[`approves_${tm}`] === '1');
      if (b.id) await q('update people set display_name=$2, team_slug=$3, asana_user_gid=$4, email=$5, active=$6, shift=$7, approves_teams=$8, sees_all=$9 where id=$1', [Number(b.id), b.display_name, team, gid, b.email || null, b.active === '1', shift ? JSON.stringify(shift) : null, approves, b.sees_all === '1']);
      else await q('insert into people (display_name, team_slug, asana_user_gid, email, active, shift) values ($1,$2,$3,$4,true,$5)', [b.display_name, team, gid, b.email || null, shift ? JSON.stringify(shift) : null]);
      await audit({ person: b.display_name }); await notifyChange('roster');
      return back();
    }
    case 'users': {
      const email = (b.email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new HttpError(400, 'invalid email');
      const password = b.password ?? '';
      // with a first password the account is ready at once; without one a set-password link is made, as before
      if (password && passwordProblems(password).length) throw new HttpError(400, ctx.t('passwordRule'));
      if (password && (await q('select 1 from users where lower(email) = $1', [email])).length) throw new HttpError(400, 'This e-mail already has an account: set a new password on its row instead');
      const userId = await upsertUser(email, (b.name ?? '').trim() || email, { isAdmin: b.is_admin === '1', personId: b.person_id ? Number(b.person_id) : null });
      if (TEAMS.includes(b.team as (typeof TEAMS)[number])) await setGrant(userId, 'team', b.team as string, b.role === 'editor' ? 'editor' : 'viewer');
      if (password) {
        await setPasswordByAdmin(userId, password);
        await audit({ created: userId, withPassword: true }); // the password itself is never logged
        return settingsPage(ctx, { created: { name: (b.name ?? '').trim() || email, email } });
      }
      const token = await createInvite(userId, me);
      await audit({ invited: userId });
      return settingsPage(ctx, { invite: `${config.publicUrl}/invite/${token}` });
    }
    case 'password': {
      const target = await q1<{ id: number; name: string }>('select id, name from users where id = $1', [Number(b.user_id)]);
      if (!target) throw new HttpError(404, 'unknown user');
      if (!(await setPasswordByAdmin(target.id, b.password ?? ''))) throw new HttpError(400, ctx.t('passwordRule'));
      await audit({ passwordSetFor: target.id });
      return settingsPage(ctx, { passwordSet: target.name });
    }
    case 'users-bulk': {
      // One account per roster person, matched by name ("zeinab.aziz@…" ↔ "Zeinab Aziz"). Nobody else gets an account
      // this way, existing accounts are left exactly as they are, and each new one gets its own set-password link.
      const norm = (v: string) => v.toLowerCase().replace(/[^a-z\u0600-\u06FF]/g, '');
      const roster = await q<{ id: number; display_name: string }>('select id, display_name from people where active');
      const taken = new Set((await q<{ person_id: number }>('select person_id from users where person_id is not null')).map((x) => x.person_id));
      const result: BulkResult = { created: [], existing: [], skipped: [] };
      const seen = new Set<string>();
      for (const raw of (b.emails ?? '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 200)) {
        if (seen.has(raw)) continue; seen.add(raw);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw)) { result.skipped.push(raw); continue; }
        if ((await q('select 1 from users where lower(email) = $1', [raw])).length) { result.existing.push(raw); continue; }
        const local = norm(raw.split('@')[0] as string);
        const matches = roster.filter((x) => norm(x.display_name) === local);
        const person = matches.length === 1 ? matches[0] : undefined;
        if (!person || taken.has(person.id)) { result.skipped.push(raw); continue; }
        const userId = await upsertUser(raw, person.display_name, { personId: person.id });
        taken.add(person.id);
        await q('update people set email = $2 where id = $1 and (email is null or email = \'\')', [person.id, raw]);
        result.created.push({ name: person.display_name, email: raw, link: `${config.publicUrl}/invite/${await createInvite(userId, me)}` });
      }
      await audit({ bulkInvited: result.created.length, skipped: result.skipped.length });
      return settingsPage(ctx, { bulk: result });
    }
    case 'invite': {
      const token = await createInvite(Number(b.user_id), me);
      await audit({ reinvited: Number(b.user_id) });
      return settingsPage(ctx, { invite: `${config.publicUrl}/invite/${token}` });
    }
    case 'grants': {
      const [scopeType, scopeId] = (b.scope ?? '').split(':');
      const role = (['viewer', 'editor', 'admin'].includes(b.role ?? '') ? b.role : 'viewer') as Role;
      if ((scopeType !== 'team' && scopeType !== 'project') || !scopeId) throw new HttpError(400, 'invalid scope');
      await setGrant(Number(b.user_id), scopeType, scopeId, role);
      await audit({ grant: b.scope, role, user: b.user_id });
      return back();
    }
    case 'grant-delete': {
      await q('delete from grants where id = $1', [id]); await audit({ grantDeleted: id });
      return back();
    }
    case 'asana-sync': case 'asana-verify': case 'asana-webhooks': {
      // The worker performs Asana calls; the web process only queues the request.
      await setSyncState(`request:${ctx.source}`, { action: action.replace('asana-', ''), at: new Date().toISOString(), by: me });
      await q("select pg_notify('digitell_worker', $1)", [JSON.stringify({ source: ctx.source, action: action.replace('asana-', '') })]);
      return back();
    }
    case 'asana-writes': {
      // The explicit admin action that lets team members change their own tasks' time and status in Asana.
      await setSetting('asanaWritesEnabled', b.enabled === '1'); await audit({ asanaWritesEnabled: b.enabled === '1' }); await notifyChange('settings');
      return back();
    }
    case 'asana-disconnect': { await disconnectOAuth(); await audit({}); return back(); }
    case 'reprocess': { await reprocess(ctx.source, null); await notifyChange('reprocess'); return back(); }
    default: throw new HttpError(404, 'unknown action');
  }
}

export async function projectAction(ctx: Ctx, gid: string | null): Promise<Reply> {
  requireAdmin(ctx);
  const b = ctx.body;
  if (gid === null) {
    if (!/^\d+$/.test(b.gid ?? '')) throw new HttpError(400, 'GID must be digits');
    await q(`insert into projects (gid, name, enabled, priority, field_map, requirements, options) values ($1, $2, false, 100, '{}', '{}', '{}') on conflict (gid) do nothing`, [b.gid, (b.name ?? '').trim() || b.gid]);
    return back('/projects');
  }
  const fieldMap: Record<string, string> = {};
  for (const k of FIELD_KEYS) {
    const v = (b[`field_${k}`] ?? '').trim();
    if (v && !/^\d+$/.test(v)) throw new HttpError(400, `${k} must be a numeric GID`);
    if (v) fieldMap[k] = v;
  }
  const requirements = Object.fromEntries((['total_time', 'description', 'start_end', 'date'] as const).map((k) => [k, b[`req_${k}`] === '1']));
  const options = { attributionFallback: b.attributionFallback === 'assignee' ? 'assignee' : 'none', dateFallback: ['completed_at', 'due_on'].includes(b.dateFallback ?? '') ? b.dateFallback : 'none' };
  const team = TEAMS.includes(b.team_slug as (typeof TEAMS)[number]) ? b.team_slug : null;
  await q('update projects set enabled=$2, name=$3, team_slug=$4, priority=$5, field_map=$6, requirements=$7, options=$8 where gid=$1',
    [gid, b.enabled === '1', (b.name ?? '').trim() || gid, team, Number(b.priority) || 100, JSON.stringify(fieldMap), JSON.stringify(requirements), JSON.stringify(options)]);
  await q('insert into audit_log (user_id, action, detail) values ($1, $2, $3)', [(ctx.principal as NonNullable<Ctx['principal']>).id, 'project:update', JSON.stringify({ gid, fieldMap, requirements, options })]);
  // Mapping changes are applied by rebuilding records from stored raw data (both sources); keyed upserts prevent double counting.
  await reprocess('demo', null);
  await reprocess('live', null);
  await notifyChange('reprocess');
  return back('/projects');
}
