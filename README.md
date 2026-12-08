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

**Adjusting counted time** (the pencil ✎ on every entry with a time — Data Review, a person's page, a task's page — for those who decide for the team; Data Review also shows the Estimated time and by how much it was passed): every entry with a time counts as typed unless a lead acts on it — approve (when flagged), reject (not counted), or count another time for it ("1h 30m" instead of the 2 h typed; the bar then runs from the same Start for that long). This happens in DigiTell Ops only: nothing is written to Asana. The person whose time it is sees their own page as they logged it.

**Idle time** (team, person and overview pages): for each person the day's idle total — what has passed of the shift with no task and no recorded break — and, today, what they are doing right now: idle for how long and since what (the last task, the break, the start of the shift), working on a task In Progress, or on a break.

**Counted / not counted**: each person's tasks with work in the period, "n of m counted"; the not-counted count opens exactly those entries with what is wrong, so they can be fixed in Asana and counted on the next sync.

**Project Management** (`/pm`, anyone who may see a team): how many tasks each team has in the "For Review" section of its board in Asana, and which ones (owner, brand, when it was completed, how long it has waited). The list is read from the section itself on every sync (`review_queue`), not from a task field, so a task dragged in or out shows on the next sync and old tasks still waiting are counted.

**Breaks** (`/breaks`, admins, team leads and team editors): record that someone took a break from a time to a time on a day. It is drawn in purple on that person's day bar (team page, overview, their own page) and the page sums up, per person over a period, how many breaks, on how many days, the total and average length, and whether the break comes back around the same time of day. The rule it is judged against — an hour a day in as many parts as they like, not before 10:00 AM, back by 4:05 PM (Settings → schedule) — never blocks a record: a break outside it is recorded and marked ⚠ with the reason. Nothing is ever assumed to be a break.

Task comments are synced (text stored exactly as written) and the **assignee's** comments are read with fixed rules — no AI, nothing leaves the server (`src/lib/time-ranges.ts`):

- **Work spans** — `من 10:03 لـ 10:20 ومن 10:30 لـ 11:00`, `12:40 to 1:20 [...]`, `9:54-10:10`. They are added up (overlaps once) and compared with Total time.
- **Pauses** — `stopped at 10:00` … `back at 10:16`, `pending from 12:15 PM to 1:00 PM`, `break from …`. They are taken out of Start→End.
- **Meetings / waiting** are ambiguous (some people count them in the task, some do not): whichever reading agrees with the Total is used; with no Total they are not counted.
- The **Total time stays the counted value**. Data Review shows a warning when the comments say more than the Total (or Start→End less the pauses disagrees), and an info note when the comments only cover part of it. A Start→End that is longer than the Total is not reported when the comments explain the gap.
- The spans become the verified intervals of that day (the timeline shows the gaps). Total time empty: listed work spans are used (labelled); pauses or stop/back notes alone never create time.
- Asana does not change a task's `modified_at` when a comment is added, so tasks worked on since yesterday get their comments re-read every 15 minutes (webhooks, once registered, deliver them at once).

Also corrected automatically (raw values are kept as typed): End time and Total time typed in each other's fields (`9:15 | 35 Mins | 9:50` is 35 minutes, not 9 h 50) when the duration fills most of Start→End; otherwise it is only flagged.

## What the independent audit against Asana found (30 Nov)

`time_records` were compared with entries recomputed by a separate script that reads Asana directly (1,833 tasks changed in a week, 353 entries): every entry matched in raw value, minutes, owner and day, apart from the documented auto-corrections. The audit also showed that **Asana writes no change story when a task's creator fills in its time fields**, so 116 completed tasks in the week (about 4,000 minutes) had a Total but no recorded day. They are now dated by the task's completion (see rule 4 in `CLAUDE.md`).

Readers were widened for what people really type: `12 :30`, `10 : 10 AM`, `12;53`, `9:7`, `10:00 am KSA time`, `4:15` with no AM/PM (hours 1–7 are the afternoon), `around 30 mins`, `2:23 Hours`; a duration typed in End time; End and Total, or Start and End, in each other's place; several spans typed into one field. A Start→End much longer than the Total is treated as a window (recorded, not verified occupancy).

## The day view

One bar per person from the start of the shift to midnight: each span of work is its own block (hover: task and time; click: opens the task), tasks **In Progress** are amber blocks of their estimated time from their Start, and shift time with nothing recorded is "no data". Columns: worked, **till now** (worked ÷ what was expected by now), **of 8 h** with what is left, tasks, and the last work with its time. The daily target is a setting (8 h by default).

