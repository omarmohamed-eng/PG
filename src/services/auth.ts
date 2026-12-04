import { q, q1 } from '../db.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/crypto.js';

export type Role = 'admin' | 'editor' | 'viewer';
const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };

export interface Grant { scope_type: 'team' | 'project'; scope_id: string; role: Role }
export interface User { id: number; email: string; name: string; is_admin: boolean; person_id: number | null; lang: 'ar' | 'en'; active: boolean; /** an admin set this password: the person must choose their own before using the app */ must_change_password?: boolean }

export interface Principal extends User {
  grants: Grant[];
  /** Project GIDs the user may read (null = all, for admins). */
  projectAccess: Map<string, Role> | null;
  /** Teams this user leads: they approve or reject those teams' flagged time (admins decide for every team). */
  approvesTeams: string[];
}

const SESSION_DAYS = 14;

export async function login(email: string, password: string): Promise<string | null> {
  const u = await q1<{ id: number; password_hash: string | null; active: boolean }>('select id, password_hash, active from users where lower(email) = lower($1)', [email.trim()]);
  const ok = await verifyPassword(password, u?.password_hash ?? 'scrypt$AAAA$AAAA');
  if (!u || !ok || !u.active) return null;
  return createSession(u.id);
}

export async function createSession(userId: number): Promise<string> {
  const token = randomToken();
  await q(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`, [sha256(token), userId]);
  return token;
}

export async function logout(token: string) { await q('delete from sessions where token_hash = $1', [sha256(token)]); }

export async function principalFromToken(token: string | undefined): Promise<Principal | null> {
  if (!token) return null;
  const u = await q1<User>(`select u.id, u.email, u.name, u.is_admin, u.person_id, u.lang, u.active, u.must_change_password from sessions s join users u on u.id = s.user_id
    where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha256(token)]);
  if (!u) return null;
  return loadPrincipal(u);
}

export async function loadPrincipal(u: User): Promise<Principal> {
  const grants = await q<Grant>('select scope_type, scope_id, role from grants where user_id = $1', [u.id]);
  // A lead sees the teams they lead without a separate grant.
  // ...and someone marked "sees every team" sees them all. Seeing is not deciding: approvals stay with approves_teams.
  const me = u.person_id ? await q1<{ approves_teams: string[]; sees_all: boolean }>('select approves_teams, sees_all from people where id = $1 and active', [u.person_id]) : null;
  const approvesTeams = me?.approves_teams ?? [];
  const seen = me?.sees_all ? (await q<{ slug: string }>('select slug from teams')).map((x) => x.slug) : approvesTeams;
  for (const team of seen) if (!grants.some((g) => g.scope_type === 'team' && g.scope_id === team)) grants.push({ scope_type: 'team', scope_id: team, role: 'viewer' });
  let projectAccess: Map<string, Role> | null = null;
  if (!u.is_admin) {
    projectAccess = new Map();
    const projects = await q<{ gid: string; team_slug: string | null }>('select gid, team_slug from projects');
    for (const p of projects) {
      let best: Role | null = null;
      for (const g of grants) {
        if ((g.scope_type === 'project' && g.scope_id === p.gid) || (g.scope_type === 'team' && g.scope_id === p.team_slug)) {
          if (!best || RANK[g.role] > RANK[best]) best = g.role;
        }
      }
      if (!best && me?.sees_all) best = 'viewer'; // every project, including those not tied to a team
      if (best) projectAccess.set(p.gid, best);
    }
  }
  return { ...u, grants, projectAccess, approvesTeams };
}

export function teamRole(p: Principal, team: string): Role | null {
  if (p.is_admin) return 'admin';
  let best: Role | null = null;
  for (const g of p.grants) if (g.scope_type === 'team' && g.scope_id === team && (!best || RANK[g.role] > RANK[best])) best = g.role;
  return best;
}

export const atLeast = (role: Role | null, min: Role) => role !== null && RANK[role] >= RANK[min];
export const canViewTeam = (p: Principal, team: string) => atLeast(teamRole(p, team), 'viewer');
export const canEditTeam = (p: Principal, team: string) => atLeast(teamRole(p, team), 'editor');
export const canExportTeam = canEditTeam;
/** A person's own page is theirs to open, whatever teams they can otherwise see. */
export const canSeePerson = (p: Principal, person: { id: number; team_slug: string | null }) => p.person_id === person.id || (!!person.team_slug && canViewTeam(p, person.team_slug));
/** Approving or rejecting a team's flagged time: its lead(s) and admins. */
export const canApproveTeam = (p: Principal, team: string | null) => p.is_admin || (!!team && (p.approvesTeams ?? []).includes(team));
/** Recording what happened in someone's day (a break, a day of leave): an admin, the team's lead or a team editor. */
export const canRecordFor = (p: Principal, team: string | null) => p.is_admin || (!!team && (canEditTeam(p, team) || canApproveTeam(p, team)));
/** A lead's adjustment of someone's time is shown to those who may see that person's team — not on the person's own page. */
export const seesDecisions = (p: Principal, team: string | null) => p.is_admin || (!!team && canViewTeam(p, team));
export const visibleTeams = (p: Principal, all: string[]) => all.filter((t) => canViewTeam(p, t));

/** SQL-friendly list of readable project GIDs, or null for "all". */
export function readableProjects(p: Principal): string[] | null {
  return p.projectAccess === null ? null : [...p.projectAccess.keys()];
}
export function canReadTask(p: Principal, effectiveProjects: string[]): boolean {
  if (p.projectAccess === null) return true;
  return effectiveProjects.some((g) => p.projectAccess?.has(g));
}

// ---- invites: single-use set-password links
export async function createInvite(userId: number, createdBy: number | null, hours = 72): Promise<string> {
  const token = randomToken();
  await q('update invites set used_at = now() where user_id = $1 and used_at is null', [userId]);
  await q(`insert into invites (token_hash, user_id, expires_at, created_by) values ($1, $2, now() + ($3 || ' hours')::interval, $4)`, [sha256(token), userId, String(hours), createdBy]);
  return token;
}

export async function inviteUser(token: string) {
  return q1<{ user_id: number; email: string; name: string }>(`select i.user_id, u.email, u.name from invites i join users u on u.id = i.user_id
    where i.token_hash = $1 and i.used_at is null and i.expires_at > now()`, [sha256(token)]);
}

export function passwordProblems(pw: string): string[] {
  const p: string[] = [];
  if (pw.length < 12) p.push('min_length');
  return p;
}

/**
 * An admin gives an account a first (or a new) password. It is stored hashed like any other, every open session of
 * that user ends, and the person has to choose their own password at the next sign-in.
 */
export async function setPasswordByAdmin(userId: number, password: string): Promise<boolean> {
  if (passwordProblems(password).length) return false;
  const r = await q1('update users set password_hash = $1, must_change_password = true where id = $2 returning id', [await hashPassword(password), userId]);
  if (!r) return false;
  await q('delete from sessions where user_id = $1', [userId]);
  await q('update invites set used_at = now() where user_id = $1 and used_at is null', [userId]);
  return true;
}

/** The person chooses their own password, proving they know the current one. Returns what is wrong, or null. */
export async function changeOwnPassword(userId: number, current: string, next: string): Promise<'wrong_current' | 'min_length' | 'same' | null> {
  const u = await q1<{ password_hash: string | null }>('select password_hash from users where id = $1 and active', [userId]);
  if (!u || !(await verifyPassword(current, u.password_hash ?? 'scrypt$AAAA$AAAA'))) return 'wrong_current';
  if (passwordProblems(next).length) return 'min_length';
  if (next === current) return 'same';
  await q('update users set password_hash = $1, must_change_password = false where id = $2', [await hashPassword(next), userId]);
  return null;
}

export async function redeemInvite(token: string, password: string): Promise<number | null> {
  if (passwordProblems(password).length) return null;
  const hash = await hashPassword(password);
  const r = await q1<{ user_id: number }>(`update invites set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning user_id`, [sha256(token)]);
  if (!r) return null;
  await q('update users set password_hash = $1, must_change_password = false where id = $2', [hash, r.user_id]);
  await q('delete from sessions where user_id = $1', [r.user_id]);
  return r.user_id;
}

export async function upsertUser(email: string, name: string, opts: { isAdmin?: boolean; personId?: number | null; lang?: 'ar' | 'en' } = {}): Promise<number> {
  const r = await q1<{ id: number }>(`insert into users (email, name, is_admin, person_id, lang) values ($1, $2, $3, $4, $5)
    on conflict (email) do update set name = excluded.name, is_admin = excluded.is_admin, person_id = coalesce(excluded.person_id, users.person_id) returning id`,
  [email.trim().toLowerCase(), name, opts.isAdmin ?? false, opts.personId ?? null, opts.lang ?? 'ar']);
  return (r as { id: number }).id;
}

export async function setGrant(userId: number, scopeType: 'team' | 'project', scopeId: string, role: Role) {
  await q(`insert into grants (user_id, scope_type, scope_id, role) values ($1, $2, $3, $4) on conflict (user_id, scope_type, scope_id) do update set role = excluded.role`, [userId, scopeType, scopeId, role]);
}

/**
 * First-admin bootstrap for hosts without a shell (e.g. Render free). While no admin has set a
 * password and no unexpired invite is pending, a start creates a single-use 24 h set-password invite for
 * BOOTSTRAP_ADMIN_EMAIL and returns its token (logged once). A pending invite is never revoked by a restart.
 */
export async function ensureBootstrapAdmin(email: string | undefined): Promise<string | null> {
  const e = (email ?? '').trim().toLowerCase();
  if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return null;
  const ready = await q1('select 1 from users where is_admin and password_hash is not null and active limit 1');
  if (ready) return null;
  const id = await upsertUser(e, e.split('@')[0] as string, { isAdmin: true });
  // A restart must not revoke a link the admin may be about to open (e.g. one from create-admin).
  const pending = await q1('select 1 from invites where user_id = $1 and used_at is null and expires_at > now() limit 1', [id]);
  if (pending) return null;
  return createInvite(id, null, 24);
}
