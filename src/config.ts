/** Runtime configuration. Secrets come only from environment variables, never from the repo. */
const env = (k: string, d = '') => process.env[k] ?? d;

export const config = {
  get nodeEnv() { return env('NODE_ENV', 'development'); },
  get isProd() { return env('NODE_ENV') === 'production'; },
  get port() { return Number(env('PORT', '3000')); },
  get databaseUrl() { return env('DATABASE_URL', 'postgres://postgres@localhost:5432/digitell'); },
  get databaseSsl() { return env('DATABASE_SSL') === 'true'; },
  /** Optional dedicated schema (e.g. "digitell" on Supabase, so tables are not in the API-exposed public schema). */
  get dbSchema() {
    const v = env('DB_SCHEMA');
    if (v && !/^[a-z_][a-z0-9_]{0,62}$/.test(v)) throw new Error('DB_SCHEMA must be a lowercase identifier');
    return v || null;
  },
  /** Keep small on poolers with low connection limits (e.g. Supabase free tier). */
  get dbPoolMax() { return Math.max(1, Number(env('DB_POOL_MAX', '10')) || 10); },
  get publicUrl() { return env('PUBLIC_URL', `http://localhost:${env('PORT', '3000')}`).replace(/\/$/, ''); },
  get encryptionKey() { return env('APP_ENCRYPTION_KEY'); },
  get asanaClientId() { return env('ASANA_CLIENT_ID'); },
  get asanaClientSecret() { return env('ASANA_CLIENT_SECRET'); },
  /** What a team member's own connection may do: read and update tasks, read a field's choices, identify the user. */
  get asanaUserScopes() { return env('ASANA_USER_SCOPES', 'tasks:read tasks:write custom_fields:read users:read'); },
  get asanaRedirectUri() { return `${this.publicUrl}/auth/asana/callback`; },
  /** Read-only scopes. webhooks:write registers webhooks (not a task write). Override if Asana renames scopes. */
  get asanaScopes() { return env('ASANA_OAUTH_SCOPES', 'tasks:read projects:read users:read workspaces:read stories:read custom_fields:read time_tracking_entries:read webhooks:read webhooks:write'); },
  get asanaBaseUrl() { return env('ASANA_BASE_URL', 'https://app.asana.com/api/1.0'); },
  get asanaFixturesDir() { return env('ASANA_FIXTURES_DIR'); },
  get syncIntervalSec() { return Number(env('SYNC_INTERVAL_SEC', '300')); },
  /** Only tasks open or completed within this many days are synced (0 = all history). */
  get syncCompletedSinceDays() { return Number(env('SYNC_COMPLETED_SINCE_DAYS', '90')); },
  get reconcileIntervalSec() { return Number(env('RECONCILE_INTERVAL_SEC', '21600')); },
};

/** Fail fast on missing production secrets instead of failing later mid-request. */
export function assertProductionConfig() {
  if (!config.isProd) return;
  const missing = ['DATABASE_URL', 'APP_ENCRYPTION_KEY', 'PUBLIC_URL'].filter((k) => !process.env[k]);
  if (missing.length) { console.error(`[config] missing required environment variables: ${missing.join(', ')}`); process.exit(1); }
  if (Buffer.from(config.encryptionKey, 'base64').length !== 32) { console.error('[config] APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded'); process.exit(1); }
}
