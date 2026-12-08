-- A task's start date in Asana. A task with a start date earlier than its due date runs over several days: its work
-- is counted on the days within that range, not all on the due date.
alter table asana_tasks add column if not exists start_on date;
