# DigiTell Ops

Internal operations dashboard for the **digi-tell.co** Asana workspace (`1202318242154269`): team occupancy, recorded hours and data-quality review, with Arabic (RTL) and English UI.

**Stack:** Node 22 + TypeScript (no framework; server-rendered HTML + a tiny live client), PostgreSQL 16, and a separate always-on worker. One Docker image runs both processes.

## Pages
| Path | What |
|---|---|
| `/team/marketing`, `/team/technical`, `/team/data` | Every rostered employee for a date (+ optional as-of time): scheduled net time so far, recorded, verified occupancy, logged-time ratio (duration-only records), tasks worked on vs completed (separate), last verified work + task, confirmed idle vs missing coverage. Live updates, running timers tick each second. |
| `/team/<team>/person/<id>` | Tasks & subtasks for a date range: original description, work notes, time per task, estimate, status, source, raw + parsed Total/Start/End, discrepancy, entered-by vs owner, counted/not-counted reason, Asana link. Timer (Start/Pause/Resume/Stop) and manual timestamped sessions; editors record confirmed idle. CSV export for editors/admins. |
| `/review` | Data Review: per-person completeness, every issue to fix (missing/invalid Total time, description, Start/End, date, unknown entered-by, completed without time, worker ≠ owner, discrepancies, field conflicts), coverage gaps. Filters: dates, team, person. Required fields are configurable per project. |
| More → `/projects`, `/tasks`, `/journeys`, `/weekly`, `/settings` | Project scope + field mapping + verification, task search + raw detail, Yammak journey drafts, rule-based weekly summary, admin settings (schedule, mode, Asana, roster, users/grants/invites). |

## Key behaviour
- **Time import fix:** Total time is resolved by *field GID per applicable project membership* (`src/asana/normalize.ts`). The 29 Nov 2026 bug (completed tasks with 0 h) came from picking the similarly-named blank field. Acceptance: task `1220718539442545` → `"2h "` = 120 min (3:55 PM–6:02 PM, +7 min discrepancy kept); task `1220774158083277` → `"1h 30m"` = 90 min (1:27 PM–3:35 PM, +38 min).
- **Durations:** shared Arabic/English parser (`3H`, `3.25H`, `تلاتة وربع H`, `ساعة ونص`, `ستين دقيقة`, `تسعين دقيقة`, Arabic digits, decimal commas, mixed units); blank / invalid / zero are distinct.
- **Occupancy:** union of verified intervals inside the elapsed shift, breaks and overlaps excluded (225 of 300 min = 75%). Default Sun–Thu 09:00–18:00, 1 h break at 13:00, Asia/Riyadh — all editable.
- **Sync:** worker processes signed webhooks (fetches only affected tasks), with retries/backoff and 429 handling; incremental sync every 5 min as fallback and a full reconcile every 6 h. Saved changes reach dashboards through SSE.

## Local development
```bash
npm install --include=dev
export DATABASE_URL=postgres://postgres@localhost:5432/digitell TEST_DATABASE_URL=postgres://postgres@localhost:5432/digitell_test
npm run migrate && npm run seed:demo          # demo data via the real sync pipeline from fixtures/asana
npm run create-admin -- you@digi-tell.co "Your Name"   # prints a single-use set-password link
npm run dev            # web on :3000
npm run dev:worker     # worker
npm run check          # lint + typecheck + tests + build
```
Or `APP_ENCRYPTION_KEY=$(openssl rand -base64 32) docker compose up` for Postgres + web + worker.

See **DEPLOY.md** for managed hosting and Asana OAuth/webhook setup, and **CLAUDE.md** for the engineering rules.

## Comments as a work log

Task comments are synced (text stored exactly as written) and the **assignee's** comments are read with fixed rules — no AI, nothing leaves the server (`src/lib/time-ranges.ts`):

- **Work spans** — `من 10:03 لـ 10:20 ومن 10:30 لـ 11:00`, `12:40 to 1:20 [...]`, `9:54-10:10`. They are added up (overlaps once) and compared with Total time.
- **Pauses** — `stopped at 10:00` … `back at 10:16`, `pending from 12:15 PM to 1:00 PM`, `break from …`. They are taken out of Start→End.
- **Meetings / waiting** are ambiguous (some people count them in the task, some do not): whichever reading agrees with the Total is used; with no Total they are not counted.
- The **Total time stays the counted value**. Data Review shows a warning when the comments say more than the Total (or Start→End less the pauses disagrees), and an info note when the comments only cover part of it. A Start→End that is longer than the Total is not reported when the comments explain the gap.
- The spans become the verified intervals of that day (the timeline shows the gaps). Total time empty: listed work spans are used (labelled); pauses or stop/back notes alone never create time.
- Asana does not change a task's `modified_at` when a comment is added, so tasks worked on since yesterday get their comments re-read every 15 minutes (webhooks, once registered, deliver them at once).

Also corrected automatically (raw values are kept as typed): End time and Total time typed in each other's fields (`9:15 | 35 Mins | 9:50` is 35 minutes, not 9 h 50) when the duration fills most of Start→End; otherwise it is only flagged.
