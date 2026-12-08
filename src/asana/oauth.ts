import { q, q1 } from '../db.js';
import { config } from '../config.js';
import { decrypt, encrypt, randomToken } from '../lib/crypto.js';
import { WORKSPACE_GID } from './defaults.js';

/**
 * Read-only Asana OAuth (authorization code grant). Tokens are encrypted at rest and never sent to
 * the browser. Callback URL to register in the Asana developer console: `${PUBLIC_URL}/auth/asana/callback`.
 */
export function oauthConfigured(): boolean {
  return !!(config.asanaClientId && config.asanaClientSecret);
}

export async function startOAuth(userId: number, purpose: 'workspace' | 'user' = 'workspace'): Promise<string> {
  const state = randomToken(24);
  await q('delete from oauth_states where created_at < now() - interval \'15 minutes\'');
  await q('insert into oauth_states (state, user_id, purpose) values ($1, $2, $3)', [state, userId, purpose]);
  const qs = new URLSearchParams({ client_id: config.asanaClientId, redirect_uri: config.asanaRedirectUri, response_type: 'code', state, scope: purpose === 'user' ? config.asanaUserScopes : config.asanaScopes });
  return `https://app.asana.com/-/oauth_authorize?${qs}`;
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number; data?: { gid: string; name: string } };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch('https://app.asana.com/-/oauth_token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.asanaClientId, client_secret: config.asanaClientSecret, redirect_uri: config.asanaRedirectUri, ...params }),
  });
  if (!res.ok) throw new Error(`Asana token endpoint returned ${res.status}`);
  return (await res.json()) as TokenResponse;
}

export async function completeOAuth(code: string, state: string, actingUserId: number): Promise<{ ok: true; user: string; purpose: 'workspace' | 'user' } | { ok: false; error: string }> {
  const st = await q1<{ user_id: number; purpose: 'workspace' | 'user' }>('delete from oauth_states where state = $1 and created_at > now() - interval \'15 minutes\' returning user_id, purpose', [state]);
  if (!st || st.user_id !== actingUserId) return { ok: false, error: 'invalid or expired state' };
  if (st.purpose === 'user') return completeUserOAuth(code, st.user_id);
  const t = await tokenRequest({ grant_type: 'authorization_code', code });
  const me = await fetch(`${config.asanaBaseUrl}/users/me?opt_fields=name,workspaces.name`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  const meJson = (await me.json()) as { data?: { gid: string; name: string; workspaces?: { gid: string }[] } };
  if (!meJson.data?.workspaces?.some((w) => w.gid === WORKSPACE_GID)) return { ok: false, error: `the authorising Asana user is not in workspace ${WORKSPACE_GID}` };
  await saveTokens(t, meJson.data.gid, meJson.data.name);
  return { ok: true, user: meJson.data.name, purpose: 'workspace' };
}

/**
 * A team member connects their own Asana account so that what they change from the app is changed in Asana as them.
 * The Asana account must be the one their roster entry points to: nobody connects as somebody else.
 */
async function completeUserOAuth(code: string, userId: number): Promise<{ ok: true; user: string; purpose: 'user' } | { ok: false; error: string }> {
  const t = await tokenRequest({ grant_type: 'authorization_code', code });
  const me = await fetch(`${config.asanaBaseUrl}/users/me`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  const who = ((await me.json()) as { data?: { gid: string; name: string } }).data;
  const person = await q1<{ asana_user_gid: string | null }>('select p.asana_user_gid from users u join people p on p.id = u.person_id where u.id = $1', [userId]);
  if (!who?.gid) return { ok: false, error: 'Asana did not say who authorised the connection' };
  if (!person?.asana_user_gid || person.asana_user_gid !== who.gid) return { ok: false, error: `That Asana account (${who.name}) is not the one linked to your name here. Sign in to Asana as yourself and try again.` };
  await q(`insert into user_asana_tokens (user_id, access_enc, refresh_enc, expires_at, asana_user_gid, asana_user_name, scopes, updated_at) values ($1,$2,$3,$4,$5,$6,$7, now())
    on conflict (user_id) do update set access_enc = excluded.access_enc, refresh_enc = coalesce(excluded.refresh_enc, user_asana_tokens.refresh_enc), expires_at = excluded.expires_at,
      asana_user_gid = excluded.asana_user_gid, asana_user_name = excluded.asana_user_name, scopes = excluded.scopes, updated_at = now()`,
  [userId, encrypt(t.access_token), t.refresh_token ? encrypt(t.refresh_token) : null, new Date(Date.now() + (t.expires_in ?? 3600) * 1000 - 60000), who.gid, who.name, config.asanaUserScopes]);
  return { ok: true, user: who.name, purpose: 'user' };
}

/** The user's own access token, refreshed when it has expired. Never sent to the browser, never logged. */
export async function getUserAccessToken(userId: number): Promise<string | null> {
  const row = await q1<{ access_enc: string; refresh_enc: string | null; expires_at: Date | null }>('select access_enc, refresh_enc, expires_at from user_asana_tokens where user_id = $1', [userId]);
  if (!row) return null;
  if (row.expires_at && row.expires_at.getTime() > Date.now()) return decrypt(row.access_enc);
  if (!row.refresh_enc || !oauthConfigured()) return null;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_enc) });
  await q('update user_asana_tokens set access_enc = $2, refresh_enc = coalesce($3, refresh_enc), expires_at = $4, updated_at = now() where user_id = $1',
    [userId, encrypt(t.access_token), t.refresh_token ? encrypt(t.refresh_token) : null, new Date(Date.now() + (t.expires_in ?? 3600) * 1000 - 60000)]);
  return t.access_token;
}
export const userConnection = (userId: number) => q1<{ asana_user_name: string | null; updated_at: Date }>('select asana_user_name, updated_at from user_asana_tokens where user_id = $1', [userId]);
export async function disconnectUser(userId: number) { await q('delete from user_asana_tokens where user_id = $1', [userId]); }

async function saveTokens(t: TokenResponse, gid?: string, name?: string) {
  const expires = new Date(Date.now() + (t.expires_in ?? 3600) * 1000 - 60000);
  await q(`insert into oauth_tokens (id, access_enc, refresh_enc, expires_at, asana_user_gid, asana_user_name, updated_at) values (1, $1, $2, $3, $4, $5, now())
    on conflict (id) do update set access_enc = excluded.access_enc, refresh_enc = coalesce(excluded.refresh_enc, oauth_tokens.refresh_enc), expires_at = excluded.expires_at,
      asana_user_gid = coalesce(excluded.asana_user_gid, oauth_tokens.asana_user_gid), asana_user_name = coalesce(excluded.asana_user_name, oauth_tokens.asana_user_name), updated_at = now()`,
  [encrypt(t.access_token), t.refresh_token ? encrypt(t.refresh_token) : null, expires, gid ?? null, name ?? null]);
}

export async function getAccessToken(): Promise<string | null> {
  const row = await q1<{ access_enc: string; refresh_enc: string | null; expires_at: Date | null }>('select access_enc, refresh_enc, expires_at from oauth_tokens where id = 1');
  // Without an OAuth connection, a read-only service token set on the server (never in the repo) is used.
  if (!row) return process.env.ASANA_ACCESS_TOKEN || null;
  if (row.expires_at && row.expires_at.getTime() > Date.now()) return decrypt(row.access_enc);
  if (!row.refresh_enc || !oauthConfigured()) return null;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_enc) });
  await saveTokens(t);
  return t.access_token;
}

export async function oauthStatus() {
  return q1<{ asana_user_name: string | null; expires_at: Date | null; updated_at: Date }>('select asana_user_name, expires_at, updated_at from oauth_tokens where id = 1');
}

export async function disconnectOAuth() { await q('delete from oauth_tokens'); }
