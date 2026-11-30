-- Approvals: a task that ran over its estimate, or has something missing, is approved or rejected by a team lead.
-- Approved time counts as it is; rejected time is not counted. Every decision is kept (who, when, what it was about).
create table if not exists approvals (
  id bigserial primary key,
  source text not null, record_key text not null, task_gid text not null,
  decision text not null check (decision in ('approved', 'rejected', 'reset')),
  -- what was decided on: a later change of the time in Asana makes the decision stale and the entry pending again
  minutes int, raw_total text,
  decided_by int references users(id), decided_by_name text not null, note text,
  decided_at timestamptz not null default now()
);
create index if not exists approvals_record on approvals (source, record_key, id desc);
create index if not exists approvals_task on approvals (source, task_gid);

-- Who may decide, besides admins: the teams each person leads. Owner's instruction (30 Nov): Samaa and Omar approve
-- for everyone, Eslam for the Technical team; Marwa is an admin. Editable under Settings → People.
alter table people add column if not exists approves_teams text[] not null default '{}';
update people set approves_teams = '{marketing,technical,data}' where asana_user_gid in ('1220564934354294', '1212288171585208') and approves_teams = '{}';
update people set approves_teams = '{technical}' where asana_user_gid = '1208996174096629' and approves_teams = '{}';
