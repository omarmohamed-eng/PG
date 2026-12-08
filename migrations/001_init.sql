-- DigiTell Ops initial schema
create table settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table teams (slug text primary key, name_en text not null, name_ar text not null, sort int not null default 0);
insert into teams values ('marketing','Marketing','التسويق',1), ('technical','Technical','الفريق التقني',2), ('data','Data','البيانات',3);

create table people (
  id serial primary key,
  display_name text not null,
  team_slug text references teams(slug),
  asana_user_gid text unique,
  email text,
  active boolean not null default true,
  shift jsonb,
  created_at timestamptz not null default now()
);

create table users (
  id serial primary key,
  email text not null unique,
  name text not null,
  password_hash text,
  is_admin boolean not null default false,
  person_id int references people(id) on delete set null,
  lang text not null default 'ar' check (lang in ('ar','en')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table grants (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  scope_type text not null check (scope_type in ('team','project')),
  scope_id text not null,
  role text not null check (role in ('admin','editor','viewer')),
  unique (user_id, scope_type, scope_id)
);

create table sessions (token_hash text primary key, user_id int not null references users(id) on delete cascade, expires_at timestamptz not null, created_at timestamptz not null default now());
create table invites (token_hash text primary key, user_id int not null references users(id) on delete cascade, expires_at timestamptz not null, used_at timestamptz, created_by int references users(id), created_at timestamptz not null default now());

create table projects (
  gid text primary key,
  name text not null,
  enabled boolean not null default false,
  team_slug text references teams(slug),
  priority int not null default 100,
  field_map jsonb not null default '{}',
  requirements jsonb not null default '{}',
  options jsonb not null default '{}',
  verification jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table asana_users (source text not null check (source in ('demo','live')), gid text not null, name text, email text, primary key (source, gid));

create table asana_tasks (
  source text not null check (source in ('demo','live')),
  gid text not null,
  name text not null,
  notes text,
  assignee_gid text,
  assignee_name text,
  completed boolean not null default false,
  completed_at timestamptz,
  due_on date,
  parent_gid text,
  permalink_url text,
  modified_at timestamptz,
  custom_fields jsonb not null default '[]',
  memberships jsonb not null default '[]',
  effective_projects text[] not null default '{}',
  deleted boolean not null default false,
  synced_at timestamptz not null default now(),
  primary key (source, gid)
);
create index asana_tasks_parent on asana_tasks (source, parent_gid);
create index asana_tasks_assignee_completed on asana_tasks (source, assignee_gid, completed_at);
create index asana_tasks_projects on asana_tasks using gin (effective_projects);

create table field_stories (
  source text not null, gid text not null, task_gid text not null, field_gid text, created_by_gid text, created_by_name text,
  created_at timestamptz not null, new_value text, primary key (source, gid)
);
create index field_stories_task on field_stories (source, task_gid);

create table native_time_entries (
  source text not null, gid text not null, task_gid text not null, duration_minutes int, entered_on date,
  created_by_gid text, attributable_to_gid text, primary key (source, gid)
);
create index native_time_entries_task on native_time_entries (source, task_gid);

create table time_records (
  id bigserial primary key,
  source text not null check (source in ('demo','live')),
  record_key text not null,
  kind text not null,
  task_gid text not null,
  person_gid text,
  owner_gid text,
  work_date date,
  duration_minutes int,
  raw_total text,
  raw_start text,
  raw_end text,
  start_at timestamptz,
  end_at timestamptz,
  interval_minutes int,
  discrepancy_minutes int,
  parse_status text,
  project_gid text,
  field_gid text,
  attribution_source text,
  date_source text,
  countable boolean not null default false,
  reason_code text not null,
  reason_detail text not null,
  details jsonb not null default '{}',
  computed_at timestamptz not null default now(),
  unique (source, record_key)
);
create index time_records_person_date on time_records (source, person_gid, work_date);
create index time_records_task on time_records (source, task_gid);

create table timers (
  id uuid primary key,
  source text not null default 'live',
  person_id int not null references people(id),
  task_gid text,
  task_name text,
  state text not null check (state in ('running','paused','stopped')),
  note text,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_active_timer on timers (person_id, source) where state <> 'stopped';

create table work_sessions (
  id bigserial primary key,
  source text not null default 'live' check (source in ('demo','live')),
  timer_id uuid references timers(id),
  person_id int not null references people(id),
  task_gid text,
  task_name text,
  kind text not null check (kind in ('timer','manual')),
  started_at timestamptz not null,
  ended_at timestamptz,
  note text,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);
create index work_sessions_person_time on work_sessions (source, person_id, started_at);
create unique index one_open_segment on work_sessions (timer_id) where ended_at is null;

create table idle_records (
  id bigserial primary key,
  source text not null default 'live' check (source in ('demo','live')),
  person_id int not null references people(id),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  reason text not null,
  recorded_by int not null references users(id),
  created_at timestamptz not null default now(),
  check (ended_at > started_at)
);
create index idle_person_time on idle_records (source, person_id, started_at);

create table webhooks (
  id serial primary key,
  source text not null default 'live',
  resource_gid text not null,
  asana_webhook_gid text,
  secret_enc text,
  created_at timestamptz not null default now(),
  last_heartbeat_at timestamptz,
  last_event_at timestamptz
);

create table webhook_events (
  id bigserial primary key,
  webhook_id int references webhooks(id) on delete set null,
  source text not null default 'live',
  received_at timestamptz not null default now(),
  event_created_at timestamptz,
  delivery_ms int,
  payload jsonb not null,
  processed_at timestamptz,
  attempts int not null default 0,
  last_error text,
  next_attempt_at timestamptz not null default now()
);
create index webhook_events_pending on webhook_events (next_attempt_at) where processed_at is null;

create table oauth_tokens (
  id int primary key default 1 check (id = 1),
  access_enc text not null,
  refresh_enc text,
  expires_at timestamptz,
  asana_user_gid text,
  asana_user_name text,
  updated_at timestamptz not null default now()
);
create table oauth_states (state text primary key, user_id int references users(id) on delete cascade, created_at timestamptz not null default now());

create table sync_state (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table journeys (
  id serial primary key,
  name text not null unique,
  language text not null check (language in ('en','ar')),
  priority int not null default 100,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);
create table journey_drafts (
  id serial primary key,
  journey_id int not null references journeys(id) on delete cascade,
  work_date date not null,
  step text not null,
  sort int not null,
  owner_person_id int references people(id) on delete set null,
  owner_label text,
  minutes int not null,
  title text not null,
  created_at timestamptz not null default now(),
  unique (journey_id, step),
  unique (work_date, step)
);

create table audit_log (id bigserial primary key, at timestamptz not null default now(), user_id int, action text not null, detail jsonb not null default '{}');
