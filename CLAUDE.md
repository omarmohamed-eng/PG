# CLAUDE.md — rules for working on DigiTell Ops

## Non-negotiable rules
1. **Never commit secrets.** Tokens, passwords, client secrets and `APP_ENCRYPTION_KEY` live only in environment variables / the hosting dashboard. `.env` is git-ignored. Never print passwords or tokens in logs or chat.
2. **Asana is read-only by default.** `AsanaClient` refuses non-GET calls unless `asanaWritesEnabled` is on (off by default). Webhook registration is the only non-GET call and needs an explicit admin action. Ask the owner before enabling any Asana write.
3. **Custom fields are matched by GID per project membership, never by name.** Data Tasks `total time` = `1220654123082988`, Yammak `Total time` = `1220663920902334`. A task can carry both; the applicable (enabled, highest-priority) project's field wins and a blank field never zeroes a filled one (see `src/asana/normalize.ts`).
4. **Dated, attributed accounting.** A duration counts toward a person's day only when its date *and* attribution are established: a field-change story, a native time entry, or — owner's decision, because Asana writes no story when a task's creator fills the field (about a fifth of real time) — the completion of the task (`completed_day`; the working day before when Start→End is later than the completion). Every inferred date is labelled, an open task with an undated value waits for completion, and every non-counted record carries a precise `reason_code`/`reason_detail`.
5. **Preserve raw values.** Store the raw Asana text exactly (including whitespace). Never overwrite a raw value with a parsed one; keep reported total vs Start→End discrepancies.
6. **Blank ≠ invalid ≠ zero.** Use `parseDuration` from `src/lib/duration.ts` (shared Arabic/English parser) everywhere.
7. **Idempotent reprocessing.** `time_records` are keyed by `(source, record_key)`; reprocessing after mapping changes must replace, never add.
8. **Demo and Live never mix.** Every synced/app row has `source` = `demo` | `live`; queries always filter by the active mode, and the UI labels it.
9. **Permissions are enforced on the server** (`src/services/auth.ts`): team grants for pages, project grants for task rows, editor+ for exports/idle/editing others. Never rely on hiding UI.
10. **Confirmed idle only from a trustworthy source** (team editor/admin record). There is no fixed break: time with nothing recorded is "no data", never assumed to be a break or idle; a break is shown only when one is really recorded. Days are measured against the daily target (8 h): worked, expected "till now", and what is left. Times are shown on the 12-hour clock with AM/PM.
11. **Optional AI assistant stays off** unless the owner enables it; weekly summaries are rule-based.
12. **Time belongs to the task's assignee only.** Whoever typed the value (a reviewer enters most of the team's times) is recorded as "entered by" and never credited; a task with no assignee is not counted until it is assigned.
13. **The Estimated time is what work is judged against.** It must be present (text field; the dropdown is read only when the text is empty and is never shown). Actual time may run over it by the allowance (25 %, and never flagged under 5 minutes over); beyond that the task "needs approval" — a separate count from "needs fixing". A Start→End longer than the Total is normal and not reported. A Total of 0 means the task was not done that day: nothing to count, nothing to fix.
14. **Flagged time is decided by a team lead.** Counted time that is over its estimate or has something missing waits for a decision: approved time counts as it is and is no longer flagged; rejected time is not counted. Leads decide for the teams ticked on their person (`people.approves_teams`), admins for every team; the check is on the server. Every decision is kept in `approvals` (who, when, the minutes decided on); a later change of the time in Asana makes the decision stale and the entry pending again. Pending time stays counted until someone rejects it.
15. **Comments are read with fixed rules, never AI** (`src/lib/time-ranges.ts`). Only the assignee's comments count; the Total time stays the counted value; pauses and stop/back notes never create time on their own; comment text is stored raw.

## Workflow
- `npm install --include=dev`, `npm run db:local` (Postgres 16 via docker compose) or any local Postgres 16; set `DATABASE_URL` / `TEST_DATABASE_URL`.
- `npm run check` = lint + typecheck + unit/integration tests + build. Must pass before every commit.
- `npm run test:e2e` = real web + worker + two Playwright browsers (needs Chromium and a scratch DB `digitell_e2e`).
- Small commits; tests first for parser/accounting changes. Ask before anything that costs money or touches production/Asana writes.
