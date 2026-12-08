-- When a task was created in Asana. A Start time that no story ever wrote was filled in when the task was created, so
-- the creation day is the day the work started (used for a task that ran past midnight, see normalize.ts).
alter table asana_tasks add column if not exists created_at_asana timestamptz;
