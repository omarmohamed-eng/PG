-- Team members edit the time fields and the status of their own tasks from the app. Each edit is made in Asana as
-- the person themselves (their own OAuth connection), and every attempt is recorded.
create table if not exists user_asana_tokens (
  user_id int primary key references users(id) on delete cascade,
  access_enc text not null, refresh_enc text, expires_at timestamptz,
  asana_user_gid text not null, asana_user_name text, scopes text,
  updated_at timestamptz not null default now()
);
alter table oauth_states add column if not exists purpose text not null default 'workspace';

create table if not exists asana_writes (
  id bigserial primary key,
  at timestamptz not null default now(),
  source text not null, user_id int references users(id), user_name text not null,
  task_gid text not null,
  -- the same form submitted twice (double click, retry) is written once
  idempotency_key text not null,
  status text not null check (status in ('ok', 'conflict', 'failed')),
  changes jsonb not null default '{}', error text,
  unique (user_id, idempotency_key)
);
create index if not exists asana_writes_task on asana_writes (source, task_gid, id desc);
