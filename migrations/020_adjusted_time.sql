-- A lead may count a different time for an entry than the one typed in Asana ("2 h logged, 1 h 30 accepted"), in this
-- system only: Asana is not written to and the raw values stay as they are. `adjusted_minutes` is the time to count;
-- `minutes` / `raw_total` stay what was decided on, so a later change in Asana makes the decision stale as before.
alter table approvals add column if not exists adjusted_minutes int;
alter table approvals drop constraint if exists approvals_decision_check;
alter table approvals add constraint approvals_decision_check check (decision in ('approved', 'rejected', 'skipped', 'adjusted', 'reset'));
