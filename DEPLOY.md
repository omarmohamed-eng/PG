# Deploying DigiTell Ops

Requirements: an **always-on web service**, an **always-on background worker**, and **managed PostgreSQL**, all on a platform that gives a stable HTTPS URL. Nothing depends on anyone's computer, browser, Claude Code or OpenClaw being open: the worker syncs on its own and the web service serves dashboards.

## Free option (current `render.yaml`) — Render free web + Supabase free, $0
1. Supabase project `digitell-ops` (Frankfurt, free) → Database Settings → reset the database password → Connect → **Session pooler** URI (port 5432).
2. Render → New → Blueprint → `omarmohamed-eng/PG`, branch `digitell-ops`. Enter `DATABASE_URL` (the URI above), `PUBLIC_URL`, `BOOTSTRAP_ADMIN_EMAIL`; Render generates `APP_ENCRYPTION_KEY`. Asana values can wait.
3. After deploy, open the service **Logs**: the line `first admin: open this single-use link…` gives the set-password link (valid 24 h, regenerated on each restart until a password is set).
4. Free uptime monitor (e.g. UptimeRobot) on `https://<service>/healthz` every 5 minutes so the free instance never sleeps (750 free instance-hours/month cover one service 24/7).
5. Custom domain: Render → Settings → Custom Domains → add `ops.<your-domain>` → add the CNAME it shows at your DNS provider (Network Solutions) → set `PUBLIC_URL` to it.
Limits: 512 MB RAM / shared CPU, no shell, a restart (deploy) drops SSE connections briefly; webhooks and the periodic sync keep data current while the instance is awake.

## Option A — Render paid (separate web + worker + Render Postgres)
Use the paid blueprint shape from git history (`render.yaml` before the free switch) if the always-on paid setup is approved later.
> Cost: background workers and persistent Postgres are **paid** plans on Render. Get the owner's approval before applying the blueprint.

1. Push this repository to GitHub (private).
2. Render → New → Blueprint → select the repo and branch `digitell-ops`. It creates `digitell-web` (web), `digitell-worker` (worker) and `digitell-db` (Postgres) from the same Dockerfile.
3. Set the `sync: false` variables in the dashboard:
   - `PUBLIC_URL` = the web service URL, e.g. `https://digitell-web.onrender.com` (no trailing slash)
   - `APP_ENCRYPTION_KEY` = output of `openssl rand -base64 32` (store it in a password manager; losing it invalidates stored tokens)
   - `ASANA_CLIENT_ID`, `ASANA_CLIENT_SECRET` (step 5)
4. After the first deploy, open a shell on `digitell-web` and run `node dist/src/scripts/create-admin.js you@digi-tell.co "Name"`; open the printed single-use link to set your password. Migrations run automatically at start-up (advisory-locked); migration `002_default_projects.sql` configures Yammak and Data Tasks with their field GIDs.
5. **Asana OAuth (read-only):** Asana → My apps → Create app. Redirect URL: **`${PUBLIC_URL}/auth/asana/callback`** (e.g. `https://digitell-web.onrender.com/auth/asana/callback`). Choose the read scopes listed in `.env.example` (`ASANA_OAUTH_SCOPES`); `webhooks:write` is only for registering webhooks. Then Settings → *Connect Asana (read-only)*. The callback verifies the authorising user belongs to workspace `1202318242154269`.
6. Settings → *Verify project fields* (checks Yammak `1210182543396088` and Data Tasks `1203264719876738` field GIDs), switch **Data mode → Live**, *Sync now*, then *Register webhooks* (Asana performs the X-Hook-Secret handshake against `${PUBLIC_URL}/api/asana/webhook/<id>`).

## Option B — any Docker host with managed Postgres (Railway, Fly.io, DigitalOcean App Platform…)
Run the image twice: web (`node dist/src/web/server.js`, port `$PORT`, health `/healthz`) and worker (`node dist/src/worker.js`). Provide `DATABASE_URL` (set `DATABASE_SSL=true` if the provider requires TLS without a CA bundle), `PUBLIC_URL`, `APP_ENCRYPTION_KEY`, `ASANA_CLIENT_ID`, `ASANA_CLIENT_SECRET`.

> Hostinger shared/cloud web hosting does not offer an always-on worker process or managed PostgreSQL, so it is not a fit without a VPS (which needs a server login).

## Option C — Hostinger Node.js hosting + Supabase Postgres (single process)
Hostinger web hosting runs one Node.js app and only offers MySQL, so this mode runs the web server **and** the worker in one process (`npm start` → `dist/src/main.js`) and uses Supabase for PostgreSQL.
- Build command: `npm ci --include=dev && npm run build` · Start command: `npm start` · Node.js 22.
- Environment variables (entered in hPanel, never committed): `NODE_ENV=production`, `DATABASE_URL` = Supabase **Session pooler** URI (port 5432; the transaction pooler on 6543 breaks LISTEN/NOTIFY live updates), `DATABASE_SSL=true`, `DB_POOL_MAX=5`, `DB_SCHEMA=digitell` (keeps tables out of the API-exposed `public` schema), `PUBLIC_URL`, `APP_ENCRYPTION_KEY`, `ASANA_CLIENT_ID`, `ASANA_CLIENT_SECRET`.
- Caveat: shared hosting may stop an idle Node.js process. The periodic sync then pauses until the next request; a free uptime monitor hitting `/healthz` every 5 minutes keeps it awake. Webhooks still wake it, and the reconcile catches up on start.

## Backups & restore
- Use the platform's daily Postgres backups (Render: point-in-time recovery on paid plans).
- Manual: `pg_dump -Fc "$DATABASE_URL" > digitell-$(date +%F).dump`; restore with `createdb new && pg_restore --no-owner -d new digitell-YYYY-MM-DD.dump`.
- Verified locally with docker compose: dump → restore into a fresh database → identical task/record/minute/people/migration counts.
- Also back up `APP_ENCRYPTION_KEY` separately; without it, stored Asana tokens and webhook secrets must be re-created (reconnect OAuth, re-register webhooks).

## Operations
- Dashboard header shows SSE connection, last successful Asana sync and worker heartbeat; Settings shows webhook handshake/heartbeat and delivery-time p50/p95.
- Webhook events are queued (`webhook_events`), retried with exponential backoff up to 8 attempts; periodic incremental sync + 6-hourly full reconcile repair anything missed.
- Rate limits: the client honours `Retry-After` on 429 and backs off on 5xx.
