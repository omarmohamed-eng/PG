-- What sits in each team board's "For Review" section in Asana, exactly as the section lists it (read on every sync).
-- A section is not a task field: it is read from the section itself, so a task moved in or out shows at once and
-- old tasks still waiting there are counted too.
create table if not exists review_queue (
  source text not null check (source in ('demo', 'live')),
  project_gid text not null, section_gid text not null, section_name text not null,
  task_gid text not null, task_name text not null,
  assignee_gid text, assignee_name text,
  completed boolean not null default false, completed_at timestamptz,
  project_gids text[] not null default '{}',
  position int not null default 0,
  seen_at timestamptz not null default now(),
  primary key (source, project_gid, task_gid)
);
