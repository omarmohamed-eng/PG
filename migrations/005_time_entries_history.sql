-- Time entries are now derived from each field's change history (one per person per day), so a task can
-- have several custom records. is_current marks the newest one for lists that show one line per task.
alter table time_records add column if not exists is_current boolean not null default true;
update time_records set is_current = false where kind = 'asana_native';
create index if not exists time_records_current on time_records (source, task_gid) where is_current;
