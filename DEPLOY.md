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

## Server operations (Hostinger OpenClaw APP plan, `/opt/digitell-ops`)
- **Update:** `bash /opt/digitell-ops/deploy/server/update.sh` — backs up the database and checks the dump, updates the code, rebuilds, restarts only the `app` container (seconds of downtime). Database volume, tunnels, env file and OpenClaw are never touched. It prints the previous commit; `update.sh <commit>` rolls back. Migrations are additive, so the previous version runs on the newer schema.
- **The server's own Caddyfile is kept.** Caddy is the one HTTPS entry point on port 443, so other services on the server may add their own routes to `deploy/server/Caddyfile` there. An update never puts the repository's version over an edited Caddyfile (a copy goes to the backups folder, the local file stays, Caddy is not restarted). Any other edited tracked file still stops the update before anything is touched.
- **Status:** `bash /opt/digitell-ops/deploy/server/status.sh` — read-only report with no secrets (containers, URL, sync progress and coverage, per-person minutes for yesterday/today, webhooks, OpenClaw, ports, backups).

## How sync works (v2)
1. **Recent** — every enabled project, tasks modified since the start of yesterday (any state, any creation date), plus subtasks found by workspace search (subtasks outside projects do not appear in project lists).
2. **Open** — all incomplete tasks, so upcoming work is present even if untouched for months.
3. **Backfill** — tasks completed within `SYNC_COMPLETED_SINCE_DAYS` (default 30).
Batches of 50 are stored, processed and pushed to dashboards as they arrive. Details (field-change stories, native time entries, subtasks) are fetched only for tasks whose `modified_at` changed, so a repeated or interrupted run resumes cheaply. Every 5 minutes an incremental run fetches what changed since the last success (10 min overlap); a full pass repeats every 6 h. One sync per source at a time (advisory lock). Measured on the real workspace: 10 projects, 2,440 tasks, 947 requests, 109 s for a first full run; 3 s for an incremental run.
Known limits: comments do not change a task's `modified_at`; a value copied when a task is duplicated has no field-change story, so it is shown but not counted; project membership changes are picked up by the 6-hourly full pass.

## Backups & restore
- Use the platform's daily Postgres backups (Render: point-in-time recovery on paid plans).
- Manual: `pg_dump -Fc "$DATABASE_URL" > digitell-$(date +%F).dump`; restore with `createdb new && pg_restore --no-owner -d new digitell-YYYY-MM-DD.dump`.
- Verified locally with docker compose: dump → restore into a fresh database → identical task/record/minute/people/migration counts.
- Also back up `APP_ENCRYPTION_KEY` separately; without it, stored Asana tokens and webhook secrets must be re-created (reconnect OAuth, re-register webhooks).

## Operations
- Dashboard header shows SSE connection, last successful Asana sync and worker heartbeat; Settings shows webhook handshake/heartbeat and delivery-time p50/p95.
- Webhook events are queued (`webhook_events`), retried with exponential backoff up to 8 attempts; periodic incremental sync + 6-hourly full reconcile repair anything missed.
- Rate limits: the client honours `Retry-After` on 429 and backs off on 5xx.

## Editing time and status in Asana from the app

Off by default. To use it:

1. **Asana app** (once, by the owner): Asana → developer console (`https://app.asana.com/0/my-apps`) → Create new app. Under **OAuth**: add the Redirect URL `https://<stable-address>/auth/asana/callback`; under **Permission scopes** tick `tasks:read`, `tasks:write`, `custom_fields:read`, `users:read`. Under **Manage distribution** allow the company workspace.
2. **On the server**: `bash /opt/digitell-ops/deploy/server/set-asana-app.sh` asks for the Client ID and the Client secret (hidden) and restarts the app. Never paste them into chat.
3. **Settings → Asana**: switch on "Team members editing their own time and status in Asana".
4. **Each person**, on their own page: "Connect my Asana account" (they must be signed in to Asana as themselves), then "Edit in Asana" on a task.

What the consent screen asks for: reading and updating tasks, reading custom fields, and knowing who the user is. The app only ever updates the five fields above on tasks assigned to that person. Every attempt is in the `asana_writes` table.

