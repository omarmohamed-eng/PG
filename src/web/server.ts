import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config, assertProductionConfig } from '../config.js';
import { q, q1, migrate, getPool, notifyChange } from '../db.js';
import { setLeave } from '../services/team.js';
import { html } from './html.js';
import { HttpError, type Ctx, type Reply } from './context.js';
import { csrfField, layout, TEAMS } from './layout.js';
import { translator, type Lang } from './i18n.js';
import { getSettings, getSyncState } from '../services/settings.js';
import { canEditTeam, ensureBootstrapAdmin, inviteUser, login, logout, principalFromToken, redeemInvite, visibleTeams, passwordProblems, canReadTask, canApproveTeam, canRecordFor, changeOwnPassword } from '../services/auth.js';
import { addBreak, breakOwner, deleteBreak } from '../services/breaks.js';
import { breaksPage } from './pages-breaks.js';
import { pmPage } from './pages-pm.js';
import { MAX_ADJUSTED_MINUTES, recordDecision, recordForDecision, type Decision } from '../services/approvals.js';
import { parseDuration } from '../lib/duration.js';
import { sha256 } from '../lib/crypto.js';
import { exportCsv, overviewPage, personPage, teamPage, todayLocal } from './pages-team.js';
import { journeysAction, journeysPage, projectsPage, reviewPage, taskDetailPage, tasksPage, weeklyPage } from './pages-data.js';
import { projectAction, settingsAction, settingsPage, requireAdmin } from './pages-admin.js';
import { addIdle, addManualSession, deleteSession, SessionError, timerAction } from '../services/sessions.js';
import { parseHHMM, zonedToUtc, isDateString } from '../lib/time.js';
import { handleWebhook } from '../asana/webhook.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { completeOAuth, oauthConfigured, startOAuth, disconnectUser } from '../asana/oauth.js';
import { EDITABLE, editOwnTask } from '../services/task-edit.js';

const STATIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'static');
const staticCache = new Map<string, Buffer>();
function staticFile(name: string): Buffer | null {
  if (!/^[\w.-]+$/.test(name)) return null;
  if (!staticCache.has(name) || !config.isProd) {
    const f = path.join(STATIC_DIR, name);
    if (!existsSync(f)) return null;
    staticCache.set(name, readFileSync(f));
  }
  return staticCache.get(name) ?? null;
}

function cookies(req: http.IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const secure = () => config.publicUrl.startsWith('https://');
const cookie = (name: string, value: string, maxAge: number, httpOnly = true) =>
  `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${httpOnly ? '; HttpOnly' : ''}${secure() ? '; Secure' : ''}`;

async function readBody(req: http.IncomingMessage, limit = 1_000_000): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, 'body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

// ---------------- SSE hub: one LISTEN connection per web process, fan-out to browsers
const clients = new Set<http.ServerResponse>();
let listener: pg.Client | null = null;
async function startListener() {
  listener = new pg.Client({ connectionString: config.databaseUrl, ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined });
  listener.on('error', (e) => { console.error('[sse] listener error', e.message); listener = null; setTimeout(() => void startListener().catch(() => undefined), 2000); });
  await listener.connect();
  await listener.query('listen digitell_changes');
  listener.on('notification', (n) => { for (const c of clients) c.write(`event: change\ndata: ${n.payload ?? '{}'}\n\n`); });
}
setInterval(() => { for (const c of clients) c.write(`: ping ${Date.now()}\n\n`); }, 15000).unref();

// ---------------- routing
type Handler = (ctx: Ctx, m: RegExpExecArray) => Promise<Reply>;
const routes: [string, RegExp, Handler, { auth?: boolean; csrf?: boolean }?][] = [];
const route = (method: string, pattern: string, h: Handler, o: { auth?: boolean; csrf?: boolean } = {}) => routes.push([method, new RegExp(`^${pattern}$`), h, { auth: true, csrf: true, ...o }]);
const redirect = (to: string, headers: Record<string, string | string[]> = {}): Reply => ({ status: 303, headers: { Location: to, ...headers } });
const safeBack = (b: string | undefined, d: string) => (b && b.startsWith('/') && !b.startsWith('//') ? b : d);
const need = (ctx: Ctx) => ctx.principal as NonNullable<Ctx['principal']>;

route('GET', '/healthz', async () => { await q('select 1'); return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: true }) }; }, { auth: false });
route('GET', '/', async (ctx) => {
  if (TEAMS.some((x) => ctx.visibleTeams.includes(x))) return redirect('/overview');
  // a team member with no team-wide access lands on their own page
  return redirect(ctx.myPage ?? '/review');
});
route('GET', '/lang/(ar|en)', async (ctx, m) => {
  const lang = m[1] as Lang;
  if (ctx.principal) await q('update users set lang = $1 where id = $2', [lang, ctx.principal.id]);
  return redirect(safeBack(ctx.query.get('back') ?? undefined, '/'), { 'Set-Cookie': cookie('lang', lang, 31536000, false) });
}, { auth: false });

const signinBrand = html`<div class="signin-brand" aria-label="digitell — let's talk digital"><span class="wm"><span class="wd">digi</span><span class="wt">tell</span></span><span class="zz"></span><small>LET'S TALK DIGITAL</small></div>`;
const loginPage = (ctx: Ctx, error?: string) => ({ status: error ? 401 : 200, body: layout(ctx, ctx.t('login'), html`${signinBrand}<form method="post" action="/login" class="card narrow">
  <h1>${ctx.t('login')}</h1>${error ? html`<p class="bad" role="alert">${error}</p>` : ''}
  <label>${ctx.t('email')} <input type="email" name="email" autocomplete="username" required></label>
  <label>${ctx.t('password')} <input type="password" name="password" autocomplete="current-password" required></label>
  <input type="hidden" name="next" value="${safeBack(ctx.query.get('next') ?? undefined, '/')}"><button>${ctx.t('login')}</button></form>`) });
route('GET', '/login', async (ctx) => loginPage(ctx), { auth: false });
const loginAttempts = new Map<string, { n: number; until: number }>();
route('POST', '/login', async (ctx) => {
  const ip = (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? ctx.req.socket.remoteAddress ?? '?';
  const key = `${ip}:${(ctx.body.email ?? '').toLowerCase()}`;
  const a = loginAttempts.get(key);
  if (a && a.n >= 8 && a.until > Date.now()) return loginPage(ctx, 'Too many attempts — wait 15 minutes.');
  const token = await login(ctx.body.email ?? '', ctx.body.password ?? '');
  if (!token) { loginAttempts.set(key, { n: (a?.n ?? 0) + 1, until: Date.now() + 15 * 60000 }); return loginPage(ctx, ctx.t('invalidLogin')); }
  loginAttempts.delete(key);
  return redirect(safeBack(ctx.body.next, '/'), { 'Set-Cookie': cookie('sid', token, 14 * 86400) });
}, { auth: false, csrf: false });
route('POST', '/logout', async (ctx) => { const sid = cookies(ctx.req).sid; if (sid) await logout(sid); return redirect('/login', { 'Set-Cookie': cookie('sid', '', 0) }); });

// The signed-in user chooses a new password (required right after an admin set one for them).
const passwordPage = (ctx: Ctx, error?: string): Reply => ({ status: error ? 400 : 200, body: layout(ctx, ctx.t('changePassword'), html`<form method="post" action="/account/password" class="card narrow">${csrfField(ctx)}
  <h1>${ctx.t('changePassword')}</h1>${ctx.principal?.must_change_password ? html`<p class="notice">${ctx.t('mustChangePassword')}</p>` : ''}${error ? html`<p class="bad" role="alert">${error}</p>` : ''}
  <label>${ctx.t('currentPassword')} <input type="password" name="current_password" required autocomplete="current-password"></label>
  <label>${ctx.t('newPassword')} <input type="password" name="new_password" required minlength="12" autocomplete="new-password"></label>
  <small>${ctx.t('passwordRule')}</small><button>${ctx.t('save')}</button></form>`) });
route('GET', '/account/password', async (ctx) => passwordPage(ctx));
route('POST', '/account/password', async (ctx) => {
  const problem = await changeOwnPassword(need(ctx).id, ctx.body.current_password ?? '', ctx.body.new_password ?? '');
  if (problem) return passwordPage(ctx, ctx.t(problem === 'wrong_current' ? 'pwWrongCurrent' : problem === 'same' ? 'pwSame' : 'passwordRule'));
  return redirect('/');
});

const invitePage = async (ctx: Ctx, token: string, error?: string): Promise<Reply> => {
  const inv = await inviteUser(token);
  if (!inv) return { status: 410, body: layout(ctx, ctx.t('setPassword'), html`<p class="card bad">${ctx.t('inviteInvalid')}</p>`) };
  return { status: error ? 400 : 200, body: layout(ctx, ctx.t('setPassword'), html`<form method="post" class="card narrow"><h1>${ctx.t('setPassword')}</h1><p>${inv.name} · ${inv.email}</p>
    ${error ? html`<p class="bad">${error}</p>` : ''}<label>${ctx.t('password')} <input type="password" name="password" minlength="12" autocomplete="new-password" required></label>
    <p class="muted">${ctx.t('minLength')}</p><button>${ctx.t('save')}</button></form>`) };
};
route('GET', '/invite/([\\w-]{20,})', async (ctx, m) => invitePage(ctx, m[1] as string), { auth: false });
route('POST', '/invite/([\\w-]{20,})', async (ctx, m) => {
  const pw = ctx.body.password ?? '';
  if (passwordProblems(pw).length) return invitePage(ctx, m[1] as string, ctx.t('minLength'));
  const userId = await redeemInvite(m[1] as string, pw);
  if (!userId) return invitePage(ctx, m[1] as string, ctx.t('inviteInvalid'));
  return redirect('/login');
}, { auth: false, csrf: false });

route('GET', '/overview', async (ctx) => overviewPage(ctx));
route('GET', '/team/(marketing|technical|data)', async (ctx, m) => teamPage(ctx, m[1] as string));
route('GET', '/team/(marketing|technical|data)/person/(\\d+)', async (ctx, m) => personPage(ctx, m[1] as string, Number(m[2])));
route('GET', '/export\\.csv', async (ctx) => exportCsv(ctx));
route('GET', '/review', async (ctx) => reviewPage(ctx));
route('GET', '/tasks', async (ctx) => tasksPage(ctx));
route('GET', '/breaks', async (ctx) => breaksPage(ctx));
route('GET', '/pm', async (ctx) => pmPage(ctx));
route('GET', '/tasks/(\\d+)', async (ctx, m) => taskDetailPage(ctx, m[1] as string));
route('GET', '/projects', async (ctx) => projectsPage(ctx));
route('POST', '/projects/add', async (ctx) => projectAction(ctx, null));
route('POST', '/projects/(\\d+)', async (ctx, m) => projectAction(ctx, m[1] as string));
route('GET', '/weekly', async (ctx) => weeklyPage(ctx));
route('GET', '/journeys', async (ctx) => journeysPage(ctx));
route('POST', '/journeys', async (ctx) => journeysAction(ctx, 'add'));
route('POST', '/journeys/generate', async (ctx) => journeysAction(ctx, 'generate'));
route('POST', '/journeys/(\\d+)/complete', async (ctx, m) => journeysAction(ctx, 'complete', Number(m[1])));
route('GET', '/settings', async (ctx) => settingsPage(ctx));
for (const a of ['mode', 'schedule', 'owners', 'people', 'users', 'users-bulk', 'password', 'invite', 'grants', 'reprocess']) route('POST', `/settings/${a}`, async (ctx) => settingsAction(ctx, a));
for (const a of ['sync', 'verify', 'webhooks', 'disconnect']) route('POST', `/settings/asana/${a}`, async (ctx) => settingsAction(ctx, `asana-${a}`));
route('POST', '/settings/asana-writes', async (ctx) => settingsAction(ctx, 'asana-writes'));
route('POST', '/settings/grants/(\\d+)/delete', async (ctx, m) => settingsAction(ctx, 'grant-delete', Number(m[1])));

/** A user may act on a person if it is themself, or they are editor/admin of the person's team. */
async function actorFor(ctx: Ctx, personId: number, selfAllowed = true) {
  const p = need(ctx);
  const person = await q1<{ id: number; team_slug: string | null }>('select id, team_slug from people where id = $1 and active', [personId]);
  if (!person) throw new HttpError(404, 'unknown person');
  const isSelf = p.person_id === person.id;
  if (!((selfAllowed && isSelf) || (person.team_slug && canEditTeam(p, person.team_slug)))) throw new HttpError(403, 'forbidden');
  return person;
}
async function checkTask(ctx: Ctx, gid: string | undefined): Promise<string | null> {
  if (!gid) return null;
  if (!/^\d+$/.test(gid)) throw new HttpError(400, 'bad task');
  const t = await q1<{ effective_projects: string[] }>('select effective_projects from asana_tasks where source = $1 and gid = $2 and not deleted', [ctx.source, gid]);
  if (!t || !canReadTask(need(ctx), t.effective_projects)) throw new HttpError(403, 'task not accessible');
  return gid;
}
function localTs(ctx: Ctx, date: string | undefined, time: string | undefined): Date {
  const m = parseHHMM(time ?? '');
  if (!isDateString(date) || m === null) throw new HttpError(400, 'date and time are required');
  return new Date(zonedToUtc(date, m, ctx.settings.schedule.timezone));
}
const wantsJson = (ctx: Ctx) => (ctx.req.headers.accept ?? '').includes('application/json');
const done = (ctx: Ctx, fallback: string): Reply => wantsJson(ctx) ? { headers: { 'Content-Type': 'application/json' }, body: '{"ok":true}' } : redirect(safeBack(ctx.body.back, fallback));

route('POST', '/api/timer', async (ctx) => {
  const person = await actorFor(ctx, Number(ctx.body.person_id));
  const action = ctx.body.action as 'start' | 'pause' | 'resume' | 'stop';
  if (!['start', 'pause', 'resume', 'stop'].includes(action)) throw new HttpError(400, 'bad action');
  const task = action === 'start' ? await checkTask(ctx, ctx.body.task_gid || undefined) : null;
  await timerAction(ctx.source, person.id, need(ctx).id, action, task, (ctx.body.note ?? '').slice(0, 500) || null);
  return done(ctx, '/');
});
route('POST', '/api/sessions', async (ctx) => {
  const person = await actorFor(ctx, Number(ctx.body.person_id));
  const task = await checkTask(ctx, ctx.body.task_gid || undefined);
  await addManualSession(ctx.source, person.id, need(ctx).id, task, localTs(ctx, ctx.body.date, ctx.body.start), localTs(ctx, ctx.body.date, ctx.body.end), (ctx.body.note ?? '').slice(0, 500) || null);
  return done(ctx, '/');
});
route('POST', '/api/sessions/(\\d+)/delete', async (ctx, m) => {
  const s = await q1<{ person_id: number }>('select person_id from work_sessions where id = $1 and source = $2', [Number(m[1]), ctx.source]);
  if (!s) throw new HttpError(404, 'not found');
  await actorFor(ctx, s.person_id);
  await deleteSession(ctx.source, Number(m[1]));
  return done(ctx, '/');
});
route('POST', '/api/idle', async (ctx) => {
  const person = await actorFor(ctx, Number(ctx.body.person_id), false);
  await addIdle(ctx.source, person.id, need(ctx).id, localTs(ctx, ctx.body.date, ctx.body.start), localTs(ctx, ctx.body.date, ctx.body.end), ctx.body.reason ?? '');
  return done(ctx, '/');
});
// A team lead approves or rejects a flagged time entry (or undoes a decision). Enforced here, not by hiding buttons.
route('POST', '/api/approvals', async (ctx) => {
  const p = need(ctx);
  const decision = ctx.body.decision as Decision;
  if (!['approved', 'rejected', 'skipped', 'adjusted', 'reset'].includes(decision)) throw new HttpError(400, 'bad decision');
  const rec = await recordForDecision(ctx.source, String(ctx.body.record_key ?? ''));
  if (!rec) throw new HttpError(404, 'unknown entry');
  if (!canApproveTeam(p, rec.team)) throw new HttpError(403, 'forbidden');
  // "Count this much instead": only for an entry that has a time, and the new time must be a readable duration
  let adjusted: number | null = null;
  if (decision === 'adjusted') {
    const d = parseDuration(ctx.body.minutes ?? '', 'minutes');
    if (d.status !== 'ok' || d.minutes === null || d.minutes < 1 || d.minutes > MAX_ADJUSTED_MINUTES) throw new HttpError(400, 'the time to count must be a duration between 1 minute and 24 hours');
    if (!(rec.parse_status === 'ok' && (rec.duration_minutes ?? 0) > 0)) throw new HttpError(400, 'this entry has no time to adjust');
    adjusted = d.minutes;
  }
  await recordDecision(ctx.source, String(ctx.body.record_key), rec, decision, { id: p.id, name: p.name }, ctx.body.note ?? null, adjusted);
  return done(ctx, '/review');
});
// Skipping several flagged tasks at once (the list a red/amber count opens). Only skipping: approving or rejecting
// time is done one entry at a time. Each entry is checked against the teams this user decides for.
route('POST', '/api/approvals/bulk', async (ctx) => {
  const p = need(ctx);
  if (ctx.body.decision !== 'skipped') throw new HttpError(400, 'only skipping can be done in bulk');
  const keys = [...new Set((ctx.body.record_keys ?? '').split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 200);
  const recs = [];
  for (const k of keys) { const rec = await recordForDecision(ctx.source, k); if (!rec) continue; if (!canApproveTeam(p, rec.team)) throw new HttpError(403, 'forbidden'); recs.push([k, rec] as const); }
  if (!recs.length && !p.is_admin && !(p.approvesTeams ?? []).length) throw new HttpError(403, 'forbidden');
  for (const [k, rec] of recs) await recordDecision(ctx.source, k, rec, 'skipped', { id: p.id, name: p.name }, ctx.body.note ?? null);
  return done(ctx, '/review');
});
// A day of leave for one person: recorded by an admin, the team's lead or a team editor.
route('POST', '/api/leave', async (ctx) => {
  const p = need(ctx);
  const person = await q1<{ id: number; team_slug: string | null }>('select id, team_slug from people where id = $1 and active', [Number(ctx.body.person_id)]);
  if (!person) throw new HttpError(404, 'unknown person');
  if (!canRecordFor(p, person.team_slug)) throw new HttpError(403, 'forbidden');
  if (!isDateString(ctx.body.date)) throw new HttpError(400, 'invalid date');
  await setLeave(ctx.source, person.id, ctx.body.date as string, ctx.body.on === '1', { id: p.id, name: p.name }, ctx.body.note ?? null);
  await notifyChange('leave', { source: ctx.source, person: person.id });
  return done(ctx, '/');
});
// A break someone really took (from–to on a day): recorded by an admin, the team's lead or a team editor.
route('POST', '/api/breaks', async (ctx) => {
  const p = need(ctx);
  const person = await q1<{ id: number; team_slug: string | null }>('select id, team_slug from people where id = $1 and active', [Number(ctx.body.person_id)]);
  if (!person) throw new HttpError(404, 'unknown person');
  if (!canRecordFor(p, person.team_slug)) throw new HttpError(403, 'forbidden');
  await addBreak(ctx.source, person.id, localTs(ctx, ctx.body.date, ctx.body.start), localTs(ctx, ctx.body.date, ctx.body.end), { id: p.id, name: p.name }, ctx.body.note ?? null);
  return done(ctx, '/breaks');
});
route('POST', '/api/breaks/(\\d+)/delete', async (ctx, m) => {
  const b = await breakOwner(ctx.source, Number(m[1]));
  if (!b) throw new HttpError(404, 'unknown break');
  if (!canRecordFor(need(ctx), b.team_slug)) throw new HttpError(403, 'forbidden');
  await deleteBreak(ctx.source, b.id);
  return done(ctx, '/breaks');
});
route('GET', '/api/status', async (ctx) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: ctx.source, ...ctx.status, today: todayLocal(ctx) }) }));

// ---- Asana OAuth (read-only)
route('GET', '/auth/asana/start', async (ctx) => {
  requireAdmin(ctx);
  if (!oauthConfigured()) throw new HttpError(400, 'ASANA_CLIENT_ID / ASANA_CLIENT_SECRET are not configured');
  return redirect(await startOAuth(need(ctx).id));
});
// A team member connects their own Asana account (needed to edit their tasks from the app as themselves).
route('GET', '/auth/asana/connect', async (ctx) => {
  const p = need(ctx);
  if (!oauthConfigured()) throw new HttpError(400, 'The Asana app is not set up on the server yet');
  if (!ctx.myPage) throw new HttpError(403, 'Your account is not linked to a person on the roster');
  return redirect(await startOAuth(p.id, 'user'));
});
route('POST', '/auth/asana/disconnect-me', async (ctx) => { await disconnectUser(need(ctx).id); return redirect(ctx.myPage ?? '/'); });
route('GET', '/auth/asana/callback', async (ctx) => {
  // the state belongs to the user who started the flow: an admin's workspace connection, or a member's own
  const r = await completeOAuth(ctx.query.get('code') ?? '', ctx.query.get('state') ?? '', need(ctx).id);
  if (!r.ok) throw new HttpError(400, r.error);
  if (r.purpose === 'workspace') { requireAdmin(ctx); return redirect('/settings'); }
  return redirect(`${ctx.myPage ?? '/'}?edit=connected`);
});

// A team member changes the time fields or the status of their own task; the change is made in Asana as them.
route('POST', '/api/tasks/(\\d+)/fields', async (ctx, m) => {
  const p = need(ctx);
  const pick = (prefix: string) => Object.fromEntries(EDITABLE.filter((k) => `${prefix}${k}` in ctx.body).map((k) => [k, ctx.body[`${prefix}${k}`] as string]));
  const r = await editOwnTask({ source: ctx.source, user: { id: p.id, name: p.name, person_id: p.person_id }, taskGid: m[1] as string, values: pick(''), seen: pick('seen_'), key: ctx.body.key ?? '' });
  if (r.status === 'forbidden') throw new HttpError(403, r.message);
  if (r.status === 'invalid') throw new HttpError(400, r.message);
  if (r.status === 'conflict' || r.status === 'not_connected') throw new HttpError(409, r.message);
  if (r.status === 'failed') throw new HttpError(502, r.message);
  const back = safeBack(ctx.body.back, ctx.myPage ?? '/').split('#')[0] as string;
  return redirect(`${back}${back.includes('?') ? '&' : '?'}edit=${r.status}#task-${m[1]}`);
});

// ---- Asana webhooks: verify, store, acknowledge fast; the worker fetches affected records.
route('POST', '/api/asana/webhook/(\\d+)', async (ctx, m) => {
  const hook = await q1<{ id: number; source: string; secret_enc: string | null }>('select id, source, secret_enc from webhooks where id = $1', [Number(m[1])]);
  if (!hook) return { status: 404, body: 'unknown webhook' };
  const headers = { 'x-hook-secret': ctx.req.headers['x-hook-secret'] as string | undefined, 'x-hook-signature': ctx.req.headers['x-hook-signature'] as string | undefined };
  const out = handleWebhook(headers, ctx.rawBody, hook.secret_enc ? decrypt(hook.secret_enc) : null);
  if (out.kind === 'rejected') return { status: out.status, body: out.reason };
  if (out.kind === 'handshake') {
    await q('update webhooks set secret_enc = $2 where id = $1 and secret_enc is null', [hook.id, encrypt(out.secret)]);
    return { status: 200, headers: { 'X-Hook-Secret': out.secret }, body: '' };
  }
  if (out.kind === 'heartbeat') { await q('update webhooks set last_heartbeat_at = now() where id = $1', [hook.id]); return { status: 200, body: '' }; }
  const created = out.events.map((e) => Date.parse(e.created_at ?? '')).filter((x) => !Number.isNaN(x));
  const eventAt = created.length ? Math.min(...created) : null;
  await q(`insert into webhook_events (webhook_id, source, event_created_at, delivery_ms, payload) values ($1, $2, $3, $4, $5)`,
    [hook.id, hook.source, eventAt ? new Date(eventAt) : null, eventAt ? Date.now() - eventAt : null, JSON.stringify({ events: out.events })]);
  await q('update webhooks set last_event_at = now() where id = $1', [hook.id]);
  await q("select pg_notify('digitell_worker', $1)", [JSON.stringify({ source: hook.source, action: 'webhook' })]);
  return { status: 200, body: '' };
}, { auth: false, csrf: false });

async function buildCtx(req: http.IncomingMessage, res: http.ServerResponse, url: URL, rawBody: Buffer): Promise<Ctx> {
  const c = cookies(req);
  const principal = await principalFromToken(c.sid);
  const lang: Lang = c.lang === 'en' || c.lang === 'ar' ? c.lang : principal?.lang ?? 'ar';
  const settings = await getSettings();
  const ct = req.headers['content-type'] ?? '';
  let body: Record<string, string> = {};
  if (rawBody.length && ct.includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(rawBody.toString('utf8')));
  else if (rawBody.length && ct.includes('application/json') && !url.pathname.startsWith('/api/asana/webhook')) {
    try { const j = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>; body = Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v ?? '')])); } catch { throw new HttpError(400, 'invalid JSON'); }
  }
  const mine = principal?.person_id ? await q1<{ id: number; team_slug: string | null }>('select id, team_slug from people where id = $1 and active', [principal.person_id]) : null;
  const last = principal ? await getSyncState<{ at: string }>(`last_success:${settings.dataMode}`) : null;
  const hb = principal ? await getSyncState<{ at: string; lastError?: string | null }>('worker_heartbeat') : null;
  return {
    req, res, url, query: url.searchParams, body, rawBody, principal, lang, t: translator(lang), settings, source: settings.dataMode,
    csrf: c.sid ? sha256(`csrf:${c.sid}`).slice(0, 32) : '', visibleTeams: principal ? visibleTeams(principal, [...TEAMS]) : [],
    myPage: mine?.team_slug ? `/team/${mine.team_slug}/person/${mine.id}` : null,
    status: { lastSync: last?.at ?? null, workerHeartbeat: hb?.at ?? null, lastError: hb?.lastError ?? null,
      progress: principal ? await getSyncState(`progress:${settings.dataMode}`) : null, coverage: principal ? await getSyncState(`coverage:${settings.dataMode}`) : null }, nowMs: Date.now(),
  };
}

function send(res: http.ServerResponse, r: Reply) {
  const headers: Record<string, string | string[]> = {
    'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self' https://app.asana.com",
    'Cache-Control': 'no-store', ...(secure() ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), ...r.headers,
  };
  res.writeHead(r.status ?? 200, headers);
  res.end(r.body ?? '');
}

export async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://local');
  const method = req.method ?? 'GET';
  if (method === 'GET' && url.pathname.startsWith('/static/')) {
    const name = url.pathname.slice(8);
    const f = staticFile(name);
    if (!f) return send(res, { status: 404, body: 'not found' });
    const font = name.endsWith('.woff2');
    return send(res, { headers: { 'Content-Type': font ? 'font/woff2' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.png') ? 'image/png' : 'text/javascript', 'Cache-Control': font ? 'public, max-age=31536000, immutable' : 'public, max-age=300' }, body: f });
  }
  let ctx: Ctx | null = null;
  try {
    const rawBody = method === 'POST' ? await readBody(req) : Buffer.alloc(0);
    ctx = await buildCtx(req, res, url, rawBody);
    if (method === 'GET' && url.pathname === '/events') {
      if (!ctx.principal) return send(res, { status: 401, body: 'login required' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 2000\nevent: hello\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    for (const [m, re, h, o] of routes) {
      if (m !== method) continue;
      const match = re.exec(url.pathname);
      if (!match) continue;
      if (o?.auth && !ctx.principal) {
        if (method === 'GET') return send(res, redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`));
        throw new HttpError(401, 'login required');
      }
      // a password set by an admin has to be replaced by the person's own before anything else
      if (ctx.principal?.must_change_password && !/^\/(account\/password|logout|lang\/(ar|en))$/.test(url.pathname)) {
        if (method === 'GET') return send(res, redirect('/account/password'));
        throw new HttpError(403, 'choose your own password first');
      }
      if (method === 'POST' && o?.csrf) {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'cross-origin request');
        const token = ctx.body._csrf ?? (req.headers['x-csrf-token'] as string | undefined);
        if (!ctx.csrf || token !== ctx.csrf) throw new HttpError(403, 'invalid CSRF token');
      }
      return send(res, await h(ctx, match));
    }
    throw new HttpError(404, 'not found');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : e instanceof SessionError ? 400 : 500;
    if (status === 500) console.error('[web]', e);
    const msg = status === 500 ? 'Internal error' : (e as Error).message;
    if (ctx && !(ctx.req.headers.accept ?? '').includes('application/json')) {
      const text = status === 403 ? ctx.t('forbidden') : status === 404 ? ctx.t('notFound') : msg;
      return send(res, { status, body: layout(ctx, String(status), html`<div class="card"><h1>${status}</h1><p>${text}</p>${status === 400 ? html`<p><a href="/">←</a></p>` : ''}</div>`) });
    }
    return send(res, { status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: msg }) });
  }
}

export async function startServer(port = config.port) {
  assertProductionConfig();
  await migrate();
  const bootstrap = await ensureBootstrapAdmin(process.env.BOOTSTRAP_ADMIN_EMAIL);
  if (bootstrap) console.log(`[web] first admin: open this single-use link within 24h to set the password: ${config.publicUrl}/invite/${bootstrap}`);
  await startListener();
  const server = http.createServer((req, res) => void handle(req, res));
  server.keepAliveTimeout = 65000;
  await new Promise<void>((r) => server.listen(port, r));
  console.log(`[web] listening on :${port} (${config.publicUrl})`);
  const stop = async () => { server.close(); for (const c of clients) c.end(); await listener?.end().catch(() => undefined); await getPool().end().catch(() => undefined); process.exit(0); };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
  return server;
}


if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) void startServer();
