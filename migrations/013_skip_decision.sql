-- "Skip": a lead dismisses a flagged task without anything being fixed (the time, counted or not, is left as it is).
alter table approvals drop constraint if exists approvals_decision_check;
alter table approvals add constraint approvals_decision_check check (decision in ('approved', 'rejected', 'skipped', 'reset'));
