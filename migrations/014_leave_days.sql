-- A day off for one person, recorded by an admin, their team lead or a team editor. A person on leave is not expected
-- to work that day: no target, nothing "left", not part of the team's figures — and the day says so.
create table if not exists leave_days (
  source text not null default 'live' check (source in ('demo', 'live')),
  person_id int not null references people(id) on delete cascade,
  day date not null,
  note text,
  recorded_by int references users(id), recorded_by_name text not null,
  created_at timestamptz not null default now(),
  primary key (source, person_id, day)
);
